use futures_util::StreamExt;
use serde::Deserialize;
use std::time::Instant;
use tauri::ipc::Channel;
use tokio::sync::watch;

use crate::llm::{
    ChatStreamRequest, FimCompletionRequest, ModelInfo, OllamaPullEvent, StreamChunkEvent,
};

#[derive(Debug, Deserialize)]
struct OpenAiModelsResponse {
    data: Vec<OpenAiModelEntry>,
}

#[derive(Debug, Deserialize)]
struct OpenAiModelEntry {
    id: String,
    owned_by: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OllamaTagsResponse {
    models: Vec<OllamaTagEntry>,
}

#[derive(Debug, Deserialize)]
struct OllamaTagEntry {
    name: String,
    size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct StreamResponseChunk {
    choices: Vec<StreamChoice>,
}

#[derive(Debug, Deserialize)]
struct StreamChoice {
    delta: Option<StreamDelta>,
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct StreamDelta {
    content: Option<String>,
    /// DeepSeek / llama.cpp `--reasoning-format` / vLLM reasoning field
    reasoning_content: Option<String>,
    /// Ollama / OpenRouter reasoning alias
    reasoning: Option<String>,
}

fn normalize_base_url(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_string()
}

pub async fn fetch_models(
    client: &reqwest::Client,
    base_url: &str,
    api_key: Option<&str>,
) -> Result<Vec<ModelInfo>, String> {
    let base = normalize_base_url(base_url);
    let models_url = if base.ends_with("/v1") {
        format!("{}/models", base)
    } else {
        format!("{}/v1/models", base)
    };

    let mut req = client.get(&models_url);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    if let Ok(resp) = req.send().await {
        if resp.status().is_success() {
            if let Ok(parsed) = resp.json::<OpenAiModelsResponse>().await {
                return Ok(parsed
                    .data
                    .into_iter()
                    .map(|m| ModelInfo {
                        id: m.id,
                        owned_by: m.owned_by,
                        size_bytes: None,
                    })
                    .collect());
            }
        }
    }

    // Fallback to native Ollama `/api/tags` endpoint
    let ollama_root = base.trim_end_matches("/v1");
    let tags_url = format!("{}/api/tags", ollama_root);
    let resp = client
        .get(&tags_url)
        .send()
        .await
        .map_err(|e| format!("Failed to reach local LLM endpoint ({}): {}", base, e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Local LLM endpoint returned HTTP {} for model discovery.",
            resp.status()
        ));
    }

    let parsed: OllamaTagsResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid model list JSON: {}", e))?;

    Ok(parsed
        .models
        .into_iter()
        .map(|m| ModelInfo {
            id: m.name,
            owned_by: Some("ollama".to_string()),
            size_bytes: m.size,
        })
        .collect())
}

pub async fn stream_chat_completion(
    client: &reqwest::Client,
    request: ChatStreamRequest,
    on_event: Channel<StreamChunkEvent>,
    mut cancel_rx: watch::Receiver<bool>,
) -> Result<(), String> {
    let base = normalize_base_url(&request.base_url);
    let url = if base.ends_with("/v1") {
        format!("{}/chat/completions", base)
    } else {
        format!("{}/v1/chat/completions", base)
    };

    let mut payload = serde_json::json!({
        "model": request.model,
        "messages": request.messages,
        "temperature": request.temperature,
        "stream": true
    });

    if let Some(max_tokens) = request.max_tokens {
        payload["max_tokens"] = serde_json::json!(max_tokens);
    }

    let mut req = client.post(&url).json(&payload);
    if let Some(key) = request.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let response = req.send().await.map_err(|e| {
        let msg = format!("Connection error to {}: {}", url, e);
        let _ = on_event.send(StreamChunkEvent::Error {
            message: msg.clone(),
        });
        msg
    })?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        let msg = format!("LLM endpoint HTTP {}: {}", status, body);
        let _ = on_event.send(StreamChunkEvent::Error {
            message: msg.clone(),
        });
        return Err(msg);
    }

    let mut stream = response.bytes_stream();
    let mut byte_buf: Vec<u8> = Vec::with_capacity(4096);
    let started_at = Instant::now();
    let mut token_chunks: u64 = 0;
    let mut finish_reason: Option<String> = None;

    loop {
        tokio::select! {
            _ = cancel_rx.changed() => {
                if *cancel_rx.borrow() {
                    let elapsed = started_at.elapsed();
                    let tps = if elapsed.as_secs_f64() > 0.05 {
                        token_chunks as f64 / elapsed.as_secs_f64()
                    } else {
                        0.0
                    };
                    let _ = on_event.send(StreamChunkEvent::Done {
                        finish_reason: Some("cancelled".to_string()),
                        total_tokens: token_chunks,
                        tokens_per_sec: tps,
                        elapsed_ms: elapsed.as_millis() as u64,
                    });
                    return Ok(());
                }
            }
            maybe_chunk = stream.next() => {
                let Some(chunk_res) = maybe_chunk else {
                    break;
                };

                let bytes = chunk_res.map_err(|e| {
                    let msg = format!("Stream read error: {}", e);
                    let _ = on_event.send(StreamChunkEvent::Error { message: msg.clone() });
                    msg
                })?;

                byte_buf.extend_from_slice(&bytes);

                // Extract complete lines delimited by '\n' to preserve UTF-8 codepoints
                while let Some(pos) = byte_buf.iter().position(|&b| b == b'\n') {
                    let raw_line: Vec<u8> = byte_buf.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&raw_line).trim().to_string();

                    if line.is_empty() || !line.starts_with("data:") {
                        continue;
                    }

                    let data = line.trim_start_matches("data:").trim();
                    if data == "[DONE]" {
                        let elapsed = started_at.elapsed();
                        let tps = if elapsed.as_secs_f64() > 0.05 {
                            token_chunks as f64 / elapsed.as_secs_f64()
                        } else {
                            0.0
                        };
                        let _ = on_event.send(StreamChunkEvent::Done {
                            finish_reason: finish_reason.clone().or_else(|| Some("stop".to_string())),
                            total_tokens: token_chunks,
                            tokens_per_sec: tps,
                            elapsed_ms: elapsed.as_millis() as u64,
                        });
                        return Ok(());
                    }

                    if let Ok(parsed) = serde_json::from_str::<StreamResponseChunk>(data) {
                        for choice in parsed.choices {
                            if let Some(reason) = choice.finish_reason {
                                finish_reason = Some(reason);
                            }
                            if let Some(delta) = choice.delta {
                                if let Some(reasoning) = delta.reasoning_content.or(delta.reasoning) {
                                    if !reasoning.is_empty() {
                                        token_chunks += 1;
                                        let _ = on_event.send(StreamChunkEvent::ReasoningDelta {
                                            text: reasoning,
                                        });
                                    }
                                }
                                if let Some(content) = delta.content {
                                    if !content.is_empty() {
                                        token_chunks += 1;
                                        let _ = on_event.send(StreamChunkEvent::ContentDelta {
                                            text: content,
                                        });
                                    }
                                }
                            }
                        }

                        if token_chunks % 5 == 0 && token_chunks > 0 {
                            let elapsed = started_at.elapsed();
                            let secs = elapsed.as_secs_f64().max(0.05);
                            let _ = on_event.send(StreamChunkEvent::Metrics {
                                tokens: token_chunks,
                                tokens_per_sec: token_chunks as f64 / secs,
                                elapsed_ms: elapsed.as_millis() as u64,
                            });
                        }
                    }
                }
            }
        }
    }

    let elapsed = started_at.elapsed();
    let tps = if elapsed.as_secs_f64() > 0.05 {
        token_chunks as f64 / elapsed.as_secs_f64()
    } else {
        0.0
    };
    let _ = on_event.send(StreamChunkEvent::Done {
        finish_reason: finish_reason.or_else(|| Some("stop".to_string())),
        total_tokens: token_chunks,
        tokens_per_sec: tps,
        elapsed_ms: elapsed.as_millis() as u64,
    });
    Ok(())
}

#[derive(Debug, Deserialize)]
struct CompletionResponse {
    choices: Vec<CompletionChoice>,
}

#[derive(Debug, Deserialize)]
struct CompletionChoice {
    text: Option<String>,
}

/// Fast local Fill-In-the-Middle (FIM) code completion optimized for Qwen Coder / DeepSeek Coder.
pub async fn complete_fim(
    client: &reqwest::Client,
    request: FimCompletionRequest,
) -> Result<String, String> {
    let base = normalize_base_url(&request.base_url);
    let url = if base.ends_with("/v1") {
        format!("{}/completions", base)
    } else {
        format!("{}/v1/completions", base)
    };

    // Standard Qwen2.5/3-Coder FIM prompt format
    let prompt = format!(
        "<|fim_prefix|>{}<|fim_suffix|>{}<|fim_middle|>",
        request.prefix, request.suffix
    );

    let payload = serde_json::json!({
        "model": request.model,
        "prompt": prompt,
        "temperature": 0.1,
        "max_tokens": request.max_tokens.unwrap_or(96),
        "stream": false,
        "stop": ["\n\n", "<|endoftext|>", "<|file_sep|>", "<|fim_pad|>"]
    });

    let mut req = client
        .post(&url)
        .timeout(std::time::Duration::from_secs(4))
        .json(&payload);
    if let Some(key) = request.api_key.as_deref().filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("FIM request failed: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("FIM endpoint returned HTTP {}", resp.status()));
    }

    let parsed: CompletionResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid FIM completion JSON: {}", e))?;

    Ok(parsed
        .choices
        .into_iter()
        .next()
        .and_then(|c| c.text)
        .unwrap_or_default())
}

#[derive(Debug, Deserialize)]
struct OllamaPullChunk {
    status: Option<String>,
    completed: Option<u64>,
    total: Option<u64>,
    error: Option<String>,
}

/// Streams `POST /api/pull` on local Ollama so users can download any model directly from the chat UI.
pub async fn pull_ollama_model(
    client: &reqwest::Client,
    base_url: &str,
    model: String,
    on_progress: Channel<OllamaPullEvent>,
) -> Result<(), String> {
    let base = normalize_base_url(base_url);
    let ollama_root = base.trim_end_matches("/v1");
    let pull_url = format!("{}/api/pull", ollama_root);

    let resp = client
        .post(&pull_url)
        .json(&serde_json::json!({
            "name": model,
            "stream": true
        }))
        .send()
        .await
        .map_err(|e| {
            let msg = format!("Failed to reach Ollama at {}: {}", pull_url, e);
            let _ = on_progress.send(OllamaPullEvent::Error {
                model: model.clone(),
                message: msg.clone(),
            });
            msg
        })?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let msg = format!("Ollama pull HTTP {}: {}", status, body);
        let _ = on_progress.send(OllamaPullEvent::Error {
            model: model.clone(),
            message: msg.clone(),
        });
        return Err(msg);
    }

    let mut stream = resp.bytes_stream();
    let mut byte_buf: Vec<u8> = Vec::with_capacity(4096);

    while let Some(chunk_res) = stream.next().await {
        let bytes = chunk_res.map_err(|e| {
            let msg = format!("Ollama pull stream error: {}", e);
            let _ = on_progress.send(OllamaPullEvent::Error {
                model: model.clone(),
                message: msg.clone(),
            });
            msg
        })?;

        byte_buf.extend_from_slice(&bytes);

        while let Some(pos) = byte_buf.iter().position(|&b| b == b'\n') {
            let raw_line: Vec<u8> = byte_buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&raw_line).trim().to_string();
            if line.is_empty() {
                continue;
            }
            if let Ok(parsed) = serde_json::from_str::<OllamaPullChunk>(&line) {
                if let Some(err) = parsed.error {
                    let _ = on_progress.send(OllamaPullEvent::Error {
                        model: model.clone(),
                        message: err.clone(),
                    });
                    return Err(err);
                }
                let completed = parsed.completed.unwrap_or(0);
                let total = parsed.total.unwrap_or(0);
                let percent = if total > 0 {
                    (completed as f64 / total as f64) * 100.0
                } else {
                    0.0
                };
                let _ = on_progress.send(OllamaPullEvent::Progress {
                    model: model.clone(),
                    status: parsed.status.unwrap_or_else(|| "pulling".to_string()),
                    completed,
                    total,
                    percent,
                });
            }
        }
    }

    let _ = on_progress.send(OllamaPullEvent::Completed { model });
    Ok(())
}
