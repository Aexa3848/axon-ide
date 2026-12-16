use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::time::Instant;
use tauri::ipc::Channel;
use tokio::sync::watch;
use uuid::Uuid;

use crate::agent::tools::{
    build_unified_diff, extract_inline_tool_calls, get_builtin_tool_schemas,
    resolve_workspace_path, tool_list_files, tool_read_file, tool_search_code, ParsedToolCall,
};
use crate::agent::{AgentState, AgentStreamEvent, AgentTaskRequest};
use crate::mcp::McpState;
use crate::rag::{semantic_search, RagState};
use crate::terminal::execute_captured_command;

#[derive(Debug, Deserialize)]
struct AgentStreamChunk {
    choices: Vec<AgentChoice>,
}

#[derive(Debug, Deserialize)]
struct AgentChoice {
    delta: Option<AgentDelta>,
}

#[derive(Debug, Deserialize)]
struct AgentDelta {
    content: Option<String>,
    reasoning_content: Option<String>,
    reasoning: Option<String>,
    tool_calls: Option<Vec<ToolCallDelta>>,
}

#[derive(Debug, Deserialize)]
struct ToolCallDelta {
    index: Option<usize>,
    id: Option<String>,
    function: Option<ToolCallFunctionDelta>,
}

#[derive(Debug, Deserialize)]
struct ToolCallFunctionDelta {
    name: Option<String>,
    arguments: Option<String>,
}

#[derive(Default)]
struct AccumulatedToolCall {
    id: String,
    name: String,
    arguments_raw: String,
}

struct TurnStreamResult {
    content: String,
    tool_calls: Vec<ParsedToolCall>,
    cancelled: bool,
}

fn normalize_completions_url(base_url: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    if base.ends_with("/v1") {
        format!("{}/chat/completions", base)
    } else {
        format!("{}/v1/chat/completions", base)
    }
}

async fn stream_one_agent_turn(
    http_client: &reqwest::Client,
    req: &AgentTaskRequest,
    messages: &[Value],
    tools_schema: &Value,
    on_event: &Channel<AgentStreamEvent>,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<TurnStreamResult, String> {
    let url = normalize_completions_url(&req.base_url);
    let payload = json!({
        "model": req.model,
        "messages": messages,
        "tools": tools_schema,
        "tool_choice": "auto",
        "temperature": req.temperature,
        "stream": true
    });

    let mut http_req = http_client.post(&url).json(&payload);
    if let Some(key) = req.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
        http_req = http_req.bearer_auth(key.trim());
    }

    let response = http_req
        .send()
        .await
        .map_err(|e| format!("Failed to reach local LLM endpoint ({}): {}", url, e))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Local LLM returned HTTP {}: {}", status, body));
    }

    let mut stream = response.bytes_stream();
    let mut byte_buf: Vec<u8> = Vec::with_capacity(4096);
    let mut content_acc = String::new();
    let mut tool_acc: BTreeMap<usize, AccumulatedToolCall> = BTreeMap::new();
    let started_at = Instant::now();
    let mut token_chunks: u64 = 0;

    'stream_loop: loop {
        tokio::select! {
            _ = cancel_rx.changed() => {
                if *cancel_rx.borrow() {
                    return Ok(TurnStreamResult {
                        content: content_acc,
                        tool_calls: Vec::new(),
                        cancelled: true,
                    });
                }
            }
            maybe_chunk = stream.next() => {
                let Some(chunk_res) = maybe_chunk else {
                    break 'stream_loop;
                };
                let bytes = chunk_res.map_err(|e| format!("Stream read error: {}", e))?;
                byte_buf.extend_from_slice(&bytes);

                while let Some(pos) = byte_buf.iter().position(|&b| b == b'\n') {
                    let raw_line: Vec<u8> = byte_buf.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&raw_line).trim().to_string();

                    if !line.starts_with("data:") {
                        continue;
                    }
                    let data = line.trim_start_matches("data:").trim();
                    if data == "[DONE]" {
                        break 'stream_loop;
                    }

                    if let Ok(parsed) = serde_json::from_str::<AgentStreamChunk>(data) {
                        for choice in parsed.choices {
                            let Some(delta) = choice.delta else { continue };

                            if let Some(reasoning) = delta.reasoning_content.or(delta.reasoning) {
                                if !reasoning.is_empty() {
                                    token_chunks += 1;
                                    let _ = on_event.send(AgentStreamEvent::ReasoningDelta {
                                        text: reasoning,
                                    });
                                }
                            }

                            if let Some(text) = delta.content {
                                if !text.is_empty() {
                                    token_chunks += 1;
                                    content_acc.push_str(&text);
                                    let _ = on_event.send(AgentStreamEvent::ContentDelta { text });
                                }
                            }

                            if let Some(deltas) = delta.tool_calls {
                                for tc in deltas {
                                    token_chunks += 1;
                                    let idx = tc.index.unwrap_or(0);
                                    let entry = tool_acc.entry(idx).or_default();
                                    if let Some(id) = tc.id {
                                        entry.id = id;
                                    }
                                    if let Some(func) = tc.function {
                                        if let Some(name) = func.name {
                                            entry.name.push_str(&name);
                                        }
                                        if let Some(args_part) = func.arguments {
                                            entry.arguments_raw.push_str(&args_part);
                                        }
                                    }
                                }
                            }
                        }

                        if token_chunks > 0 && token_chunks % 5 == 0 {
                            let elapsed = started_at.elapsed();
                            let _ = on_event.send(AgentStreamEvent::Metrics {
                                tokens: token_chunks,
                                tokens_per_sec: token_chunks as f64 / elapsed.as_secs_f64().max(0.05),
                                elapsed_ms: elapsed.as_millis() as u64,
                            });
                        }
                    }
                }
            }
        }
    }

    let mut tool_calls: Vec<ParsedToolCall> = tool_acc
        .into_values()
        .filter(|tc| !tc.name.trim().is_empty())
        .enumerate()
        .map(|(i, tc)| {
            let parsed_args = serde_json::from_str::<Value>(&tc.arguments_raw)
                .unwrap_or_else(|_| json!({ "_raw": tc.arguments_raw }));
            ParsedToolCall {
                id: if tc.id.is_empty() {
                    format!("call_{}", i + 1)
                } else {
                    tc.id
                },
                name: tc.name.trim().to_string(),
                arguments: parsed_args,
            }
        })
        .collect();

    // Fallback for GGUF models outputting inline `<tool_call>{...}</tool_call>` blocks
    if tool_calls.is_empty() && content_acc.contains("<tool_call>") {
        tool_calls = extract_inline_tool_calls(&content_acc);
    }

    Ok(TurnStreamResult {
        content: content_acc,
        tool_calls,
        cancelled: false,
    })
}

pub async fn run_agent_loop(
    http_client: &reqwest::Client,
    agent_state: &AgentState,
    rag_state: &RagState,
    mcp_state: &McpState,
    request: AgentTaskRequest,
    on_event: Channel<AgentStreamEvent>,
    mut cancel_rx: watch::Receiver<bool>,
) -> Result<(), String> {
    let max_steps = request.max_steps.unwrap_or(8).clamp(1, 20);
    let workspace_root = request
        .workspace_root
        .clone()
        .filter(|p| !p.trim().is_empty())
        .unwrap_or_else(|| ".".to_string());

    let mut tools_schema = get_builtin_tool_schemas();
    let mcp_tools = mcp_state.collect_openai_tool_schemas().await;
    if let Some(arr) = tools_schema.as_array_mut() {
        arr.extend(mcp_tools);
    }

    let system_prompt = format!(
        "You are LocalGravity, an autonomous local AI software engineering agent.\n\
         Workspace root: {workspace}\n\
         Workflow:\n\
         1. Reason carefully inside <think>...</think> tags before acting.\n\
         2. Use `list_files`, `read_file`, and `search_code` to inspect the codebase before editing.\n\
         3. Use `propose_file_edit` to modify or create files (every edit goes through a user-approved Diff Artifact).\n\
         4. Use `run_terminal_command` to run builds or tests. If a command fails (non-zero exit code), analyze stderr and fix the issue.\n\
         5. When the task is complete and verified, summarize your results clearly without making further tool calls.",
        workspace = workspace_root
    );

    let mut initial_user_msg = request.goal.clone();
    if let (Some(path), Some(content)) = (
        request.active_file_path.as_deref(),
        request.active_file_content.as_deref(),
    ) {
        let preview: String = content.chars().take(6000).collect();
        initial_user_msg = format!(
            "Active editor file: `{}`\n```\n{}\n```\n\nTask: {}",
            path, preview, request.goal
        );
    }

    let mut messages: Vec<Value> = vec![
        json!({ "role": "system", "content": system_prompt }),
        json!({ "role": "user", "content": initial_user_msg }),
    ];

    for step in 1..=max_steps {
        if *cancel_rx.borrow() {
            let _ = on_event.send(AgentStreamEvent::Done {
                steps_completed: step - 1,
                summary: "Cancelled by user.".to_string(),
            });
            return Ok(());
        }

        let _ = on_event.send(AgentStreamEvent::StepStarted { step, max_steps });

        let turn = match stream_one_agent_turn(
            http_client,
            &request,
            &messages,
            &tools_schema,
            &on_event,
            &mut cancel_rx,
        )
        .await
        {
            Ok(t) => t,
            Err(e) => {
                let _ = on_event.send(AgentStreamEvent::Error { message: e.clone() });
                return Err(e);
            }
        };

        if turn.cancelled {
            let _ = on_event.send(AgentStreamEvent::Done {
                steps_completed: step,
                summary: "Generation cancelled.".to_string(),
            });
            return Ok(());
        }

        // If no tool calls were requested, the agent has produced its final answer
        if turn.tool_calls.is_empty() {
            let _ = on_event.send(AgentStreamEvent::Done {
                steps_completed: step,
                summary: "Task completed.".to_string(),
            });
            return Ok(());
        }

        // Append assistant message with tool_calls to history
        let formatted_calls: Vec<Value> = turn
            .tool_calls
            .iter()
            .map(|tc| {
                json!({
                    "id": tc.id,
                    "type": "function",
                    "function": {
                        "name": tc.name,
                        "arguments": tc.arguments.to_string()
                    }
                })
            })
            .collect();

        messages.push(json!({
            "role": "assistant",
            "content": turn.content,
            "tool_calls": formatted_calls
        }));

        // Execute each requested tool sequentially
        for tc in turn.tool_calls {
            let started = Instant::now();
            let args_preview: String = tc.arguments.to_string().chars().take(180).collect();

            let _ = on_event.send(AgentStreamEvent::ToolStarted {
                call_id: tc.id.clone(),
                name: tc.name.clone(),
                arguments_preview: args_preview,
            });

            let (ok, tool_output) = match tc.name.as_str() {
                "list_files" => match tool_list_files(&workspace_root, &tc.arguments) {
                    Ok(out) => (true, out),
                    Err(err) => (false, err),
                },
                "read_file" => match tool_read_file(&workspace_root, &tc.arguments) {
                    Ok(out) => (true, out),
                    Err(err) => (false, err),
                },
                "search_code" => match tool_search_code(&workspace_root, &tc.arguments) {
                    Ok(out) => (true, out),
                    Err(err) => (false, err),
                },
                "semantic_search" => {
                    let query = tc
                        .arguments
                        .get("query")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let top_k = tc
                        .arguments
                        .get("top_k")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(5) as usize;
                    match semantic_search(
                        http_client,
                        rag_state,
                        &request.base_url,
                        request.api_key.as_deref(),
                        query,
                        top_k,
                    )
                    .await
                    {
                        Ok(hits) if hits.is_empty() => (true, "No matching RAG chunks found.".to_string()),
                        Ok(hits) => {
                            let formatted = hits
                                .into_iter()
                                .map(|h| {
                                    format!(
                                        "[{}:{}-{} | score {:.2}]\n{}",
                                        h.file_path, h.start_line, h.end_line, h.score, h.snippet
                                    )
                                })
                                .collect::<Vec<_>>()
                                .join("\n\n---\n\n");
                            (true, formatted)
                        }
                        Err(err) => (false, err),
                    }
                }
                "propose_file_edit" => {
                    handle_propose_file_edit(
                        &workspace_root,
                        &tc.arguments,
                        agent_state,
                        &on_event,
                    )
                    .await
                }
                "run_terminal_command" => {
                    handle_run_terminal_command(
                        &workspace_root,
                        &tc.arguments,
                        agent_state,
                        &on_event,
                    )
                    .await
                }
                other if other.starts_with("mcp__") => {
                    match mcp_state.call_namespaced_tool(other, tc.arguments).await {
                        Ok(out) => (true, out),
                        Err(err) => (false, err),
                    }
                }
                other => (false, format!("Unknown tool '{}'", other)),
            };

            let preview: String = tool_output.chars().take(420).collect();
            let _ = on_event.send(AgentStreamEvent::ToolFinished {
                call_id: tc.id.clone(),
                name: tc.name.clone(),
                ok,
                output_preview: preview,
                duration_ms: started.elapsed().as_millis() as u64,
            });

            messages.push(json!({
                "role": "tool",
                "tool_call_id": tc.id,
                "name": tc.name,
                "content": tool_output
            }));
        }
    }

    let _ = on_event.send(AgentStreamEvent::Done {
        steps_completed: max_steps,
        summary: format!("Reached max step limit ({}).", max_steps),
    });
    Ok(())
}

async fn handle_propose_file_edit(
    workspace_root: &str,
    args: &Value,
    agent_state: &AgentState,
    on_event: &Channel<AgentStreamEvent>,
) -> (bool, String) {
    let Some(rel_path) = args.get("path").and_then(|v| v.as_str()) else {
        return (false, "Missing required argument 'path'".to_string());
    };
    let Some(new_content) = args.get("new_content").and_then(|v| v.as_str()) else {
        return (false, "Missing required argument 'new_content'".to_string());
    };
    let explanation = args
        .get("explanation")
        .and_then(|v| v.as_str())
        .unwrap_or("Proposed file modification");

    let full_path = match resolve_workspace_path(workspace_root, rel_path) {
        Ok(p) => p,
        Err(e) => return (false, e),
    };

    let old_content = fs::read_to_string(&full_path).unwrap_or_default();
    let unified_diff = build_unified_diff(rel_path, &old_content, new_content);

    let artifact_id = format!("diff-{}", Uuid::new_v4());
    let rx = agent_state.register_approval_gate(artifact_id.clone()).await;

    let _ = on_event.send(AgentStreamEvent::ArtifactPending {
        artifact_id: artifact_id.clone(),
        kind: "diff_preview".to_string(),
        title: format!("Edit {}", rel_path),
        summary: explanation.to_string(),
        files: vec![rel_path.to_string()],
        body: unified_diff,
    });

    match rx.await {
        Ok(decision) if decision.approved => {
            if let Some(parent) = full_path.parent() {
                if let Err(e) = fs::create_dir_all(parent) {
                    return (false, format!("Failed to create parent directories: {}", e));
                }
            }
            match fs::write(&full_path, new_content) {
                Ok(_) => {
                    let _ = on_event.send(AgentStreamEvent::ArtifactResolved {
                        artifact_id,
                        status: "approved".to_string(),
                    });
                    let _ = on_event.send(AgentStreamEvent::FileModified {
                        path: full_path.to_string_lossy().to_string(),
                    });
                    (
                        true,
                        format!("User APPROVED and applied edit to '{}'.", rel_path),
                    )
                }
                Err(e) => (false, format!("Failed to write '{}': {}", rel_path, e)),
            }
        }
        Ok(decision) => {
            let _ = on_event.send(AgentStreamEvent::ArtifactResolved {
                artifact_id,
                status: "rejected".to_string(),
            });
            let note = decision
                .feedback
                .filter(|f| !f.trim().is_empty())
                .unwrap_or_else(|| "No additional feedback provided.".to_string());
            (
                false,
                format!(
                    "User REJECTED the edit to '{}'. Feedback: {}",
                    rel_path, note
                ),
            )
        }
        Err(_) => (false, "Artifact approval gate was cancelled.".to_string()),
    }
}

async fn handle_run_terminal_command(
    workspace_root: &str,
    args: &Value,
    agent_state: &AgentState,
    on_event: &Channel<AgentStreamEvent>,
) -> (bool, String) {
    let Some(command) = args.get("command").and_then(|v| v.as_str()) else {
        return (false, "Missing required argument 'command'".to_string());
    };
    let explanation = args
        .get("explanation")
        .and_then(|v| v.as_str())
        .unwrap_or("Run shell command to verify or inspect workspace");

    let artifact_id = format!("cmd-{}", Uuid::new_v4());
    let rx = agent_state.register_approval_gate(artifact_id.clone()).await;

    let _ = on_event.send(AgentStreamEvent::ArtifactPending {
        artifact_id: artifact_id.clone(),
        kind: "command_approval".to_string(),
        title: format!("Run Command: {}", command.chars().take(48).collect::<String>()),
        summary: explanation.to_string(),
        files: vec![],
        body: format!("$ {}\n(cwd: {})", command, workspace_root),
    });

    match rx.await {
        Ok(decision) if decision.approved => {
            let _ = on_event.send(AgentStreamEvent::ArtifactResolved {
                artifact_id,
                status: "approved".to_string(),
            });

            match execute_captured_command(workspace_root, command, 90).await {
                Ok(out) => {
                    let log_body = format!(
                        "$ {}\nExit Code: {} ({} ms)\n\n--- STDOUT ---\n{}\n--- STDERR ---\n{}",
                        out.command,
                        out.exit_code,
                        out.duration_ms,
                        if out.stdout.trim().is_empty() {
                            "(empty)"
                        } else {
                            out.stdout.trim()
                        },
                        if out.stderr.trim().is_empty() {
                            "(empty)"
                        } else {
                            out.stderr.trim()
                        }
                    );

                    // Emit read-only Terminal Log artifact for user visibility
                    let _ = on_event.send(AgentStreamEvent::ArtifactPending {
                        artifact_id: format!("log-{}", Uuid::new_v4()),
                        kind: "terminal_log".to_string(),
                        title: format!(
                            "Terminal Result (exit {}): {}",
                            out.exit_code,
                            command.chars().take(40).collect::<String>()
                        ),
                        summary: format!("Finished in {} ms", out.duration_ms),
                        files: vec![],
                        body: log_body.clone(),
                    });

                    (out.exit_code == 0, log_body)
                }
                Err(e) => (false, e),
            }
        }
        Ok(decision) => {
            let _ = on_event.send(AgentStreamEvent::ArtifactResolved {
                artifact_id,
                status: "rejected".to_string(),
            });
            let note = decision
                .feedback
                .filter(|f| !f.trim().is_empty())
                .unwrap_or_else(|| "Command execution declined by user.".to_string());
            (
                false,
                format!("User REJECTED running '{}'. Feedback: {}", command, note),
            )
        }
        Err(_) => (false, "Command approval gate was cancelled.".to_string()),
    }
}
