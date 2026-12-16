use ignore::WalkBuilder;
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use similar::TextDiff;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedToolCall {
    pub id: String,
    pub name: String,
    pub arguments: Value,
}

/// Returns OpenAI / Qwen / DeepSeek compatible tool schemas exposed to the local LLM.
pub fn get_builtin_tool_schemas() -> Value {
    json!([
        {
            "type": "function",
            "function": {
                "name": "list_files",
                "description": "List files and directories inside the opened workspace (respects .gitignore).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": {
                            "type": "string",
                            "description": "Relative subdirectory path inside workspace (empty for root)."
                        },
                        "max_depth": {
                            "type": "integer",
                            "description": "Maximum traversal depth (1 to 5, default 3)."
                        }
                    }
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "read_file",
                "description": "Read a text file from the workspace with 1-based line numbers.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": {
                            "type": "string",
                            "description": "Relative path to the file inside the workspace."
                        },
                        "start_line": {
                            "type": "integer",
                            "description": "Optional 1-based start line."
                        },
                        "end_line": {
                            "type": "integer",
                            "description": "Optional 1-based inclusive end line."
                        }
                    },
                    "required": ["path"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "search_code",
                "description": "Search across workspace source files (ripgrep-like, respects .gitignore).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "Search string or regular expression."
                        },
                        "is_regex": {
                            "type": "boolean",
                            "description": "Treat query as a regex (default false)."
                        },
                        "case_sensitive": {
                            "type": "boolean",
                            "description": "Case-sensitive match (default false)."
                        }
                    },
                    "required": ["query"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "propose_file_edit",
                "description": "Propose creating or editing a file. Shows a Unified Diff Artifact to the user for approval before writing to disk.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": {
                            "type": "string",
                            "description": "Relative path of the file to create or update."
                        },
                        "new_content": {
                            "type": "string",
                            "description": "Full updated file contents."
                        },
                        "explanation": {
                            "type": "string",
                            "description": "Brief explanation of what changed and why."
                        }
                    },
                    "required": ["path", "new_content", "explanation"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "run_terminal_command",
                "description": "Request running a shell command in the workspace (build, test, lint, git status) and capture stdout/stderr/exit_code.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "Shell command to execute in workspace root."
                        },
                        "explanation": {
                            "type": "string",
                            "description": "Why this command needs to be executed."
                        }
                    },
                    "required": ["command", "explanation"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "semantic_search",
                "description": "Search indexed workspace architecture semantically using the local RAG vector index.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "Natural language description of the concept, feature, or code flow to find."
                        },
                        "top_k": {
                            "type": "integer",
                            "description": "Number of code chunks to retrieve (1-10, default 5)."
                        }
                    },
                    "required": ["query"]
                }
            }
        }
    ])
}

fn strip_windows_verbatim(path: PathBuf) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let s = path.to_string_lossy();
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(stripped);
        }
    }
    path
}

/// Resolves a relative or absolute path strictly within the workspace root to prevent traversal.
pub fn resolve_workspace_path(workspace_root: &str, raw_path: &str) -> Result<PathBuf, String> {
    let root = strip_windows_verbatim(
        fs::canonicalize(workspace_root)
            .map_err(|e| format!("Invalid workspace root '{}': {}", workspace_root, e))?,
    );

    let candidate = Path::new(raw_path);
    let joined = if candidate.is_absolute() {
        strip_windows_verbatim(candidate.to_path_buf())
    } else {
        root.join(candidate)
    };

    // Normalize without requiring target file to exist yet
    let mut normalized = PathBuf::new();
    for comp in joined.components() {
        match comp {
            Component::ParentDir => {
                normalized.pop();
            }
            Component::CurDir => {}
            other => normalized.push(other.as_os_str()),
        }
    }

    if !normalized.starts_with(&root) {
        return Err(format!(
            "Security block: '{}' escapes workspace root '{}'",
            raw_path,
            root.display()
        ));
    }

    Ok(normalized)
}

pub fn tool_list_files(workspace_root: &str, args: &Value) -> Result<String, String> {
    let rel = args.get("path").and_then(|v| v.as_str()).unwrap_or("");
    let max_depth = args
        .get("max_depth")
        .and_then(|v| v.as_u64())
        .unwrap_or(3)
        .clamp(1, 5) as usize;

    let target = if rel.trim().is_empty() {
        PathBuf::from(workspace_root)
    } else {
        resolve_workspace_path(workspace_root, rel)?
    };

    let root_canon = fs::canonicalize(workspace_root).unwrap_or_else(|_| PathBuf::from(workspace_root));
    let mut lines = Vec::new();

    for entry in WalkBuilder::new(&target)
        .max_depth(Some(max_depth))
        .hidden(false)
        .git_ignore(true)
        .build()
        .flatten()
    {
        if lines.len() >= 250 {
            lines.push("... [truncated at 250 entries]".to_string());
            break;
        }
        let path = entry.path();
        if path == target {
            continue;
        }
        let display = path
            .strip_prefix(&root_canon)
            .or_else(|_| path.strip_prefix(workspace_root))
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            lines.push(format!("{}/", display));
        } else {
            lines.push(display);
        }
    }

    lines.sort();
    if lines.is_empty() {
        Ok("(empty directory)".to_string())
    } else {
        Ok(lines.join("\n"))
    }
}

pub fn tool_read_file(workspace_root: &str, args: &Value) -> Result<String, String> {
    let rel_path = args
        .get("path")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing required argument 'path'".to_string())?;

    let full_path = resolve_workspace_path(workspace_root, rel_path)?;
    let content = fs::read_to_string(&full_path)
        .map_err(|e| format!("Could not read '{}': {}", rel_path, e))?;

    let all_lines: Vec<&str> = content.lines().collect();
    let total = all_lines.len();
    let start = args
        .get("start_line")
        .and_then(|v| v.as_u64())
        .map(|n| n.max(1) as usize)
        .unwrap_or(1);
    let end = args
        .get("end_line")
        .and_then(|v| v.as_u64())
        .map(|n| (n as usize).min(total))
        .unwrap_or_else(|| total.min(start.saturating_add(299)));

    if start > total && total > 0 {
        return Ok(format!(
            "File '{}' has {} lines; requested start_line={} is beyond EOF.",
            rel_path, total, start
        ));
    }

    let mut out = format!(
        "File: {} (showing lines {}-{} of {})\n",
        rel_path,
        start,
        end,
        total
    );

    for idx in start..=end {
        if let Some(line) = all_lines.get(idx - 1) {
            out.push_str(&format!("{:>4} | {}\n", idx, line));
        }
    }

    Ok(out)
}

pub fn tool_search_code(workspace_root: &str, args: &Value) -> Result<String, String> {
    let query = args
        .get("query")
        .and_then(|v| v.as_str())
        .filter(|q| !q.trim().is_empty())
        .ok_or_else(|| "Missing required argument 'query'".to_string())?;
    let is_regex = args
        .get("is_regex")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let case_sensitive = args
        .get("case_sensitive")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let pattern = if is_regex {
        query.to_string()
    } else {
        regex::escape(query)
    };

    let re = RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .build()
        .map_err(|e| format!("Invalid search regex: {}", e))?;

    let root_canon = fs::canonicalize(workspace_root).unwrap_or_else(|_| PathBuf::from(workspace_root));
    let mut matches = Vec::new();

    for entry in WalkBuilder::new(workspace_root)
        .git_ignore(true)
        .max_filesize(Some(1024 * 1024)) // skip files > 1 MB
        .build()
        .flatten()
    {
        if matches.len() >= 80 {
            break;
        }
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let Ok(text) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let rel = entry
            .path()
            .strip_prefix(&root_canon)
            .or_else(|_| entry.path().strip_prefix(workspace_root))
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace('\\', "/");

        for (line_idx, line) in text.lines().enumerate() {
            if re.is_match(line) {
                matches.push(format!("{}:{}: {}", rel, line_idx + 1, line.trim()));
                if matches.len() >= 80 {
                    matches.push("... [truncated at 80 matches]".to_string());
                    break;
                }
            }
        }
    }

    if matches.is_empty() {
        Ok(format!("No matches found for '{}'.", query))
    } else {
        Ok(matches.join("\n"))
    }
}

pub fn build_unified_diff(rel_path: &str, old_content: &str, new_content: &str) -> String {
    let diff = TextDiff::from_lines(old_content, new_content);
    let mut rendered = diff
        .unified_diff()
        .context_radius(3)
        .header(&format!("a/{}", rel_path), &format!("b/{}", rel_path))
        .to_string();

    if rendered.trim().is_empty() {
        rendered = format!("(No textual differences in {})", rel_path);
    }
    rendered
}

/// Fallback extractor for Qwen / Hermes / DeepSeek GGUF models that emit tool calls
/// inside `<tool_call>{"name": "...", "arguments": {...}}</tool_call>` tags in text content.
pub fn extract_inline_tool_calls(content: &str) -> Vec<ParsedToolCall> {
    let Ok(re) = Regex::new(r"(?s)<tool_call>\s*(\{.*?\})\s*</tool_call>") else {
        return Vec::new();
    };

    let mut calls = Vec::new();
    for (idx, cap) in re.captures_iter(content).enumerate() {
        if let Some(json_match) = cap.get(1) {
            if let Ok(parsed) = serde_json::from_str::<Value>(json_match.as_str()) {
                if let Some(name) = parsed.get("name").and_then(|v| v.as_str()) {
                    let arguments = parsed
                        .get("arguments")
                        .cloned()
                        .unwrap_or_else(|| json!({}));
                    calls.push(ParsedToolCall {
                        id: format!("inline_call_{}", idx + 1),
                        name: name.to_string(),
                        arguments,
                    });
                }
            }
        }
    }
    calls
}
