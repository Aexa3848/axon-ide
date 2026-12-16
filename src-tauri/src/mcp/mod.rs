use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    #[serde(default)]
    pub env: HashMap<String, String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpToolSpec {
    pub server_id: String,
    pub namespaced_name: String,
    pub original_name: String,
    pub description: String,
    pub input_schema: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerStatus {
    pub config: McpServerConfig,
    pub connected: bool,
    pub tools: Vec<McpToolSpec>,
    pub last_error: Option<String>,
}

struct LiveMcpProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    next_id: AtomicU64,
    tools: Vec<McpToolSpec>,
}

impl LiveMcpProcess {
    async fn send_request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let req = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        });
        let mut line = serde_json::to_string(&req).map_err(|e| e.to_string())?;
        line.push('\n');

        self.stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| format!("MCP stdin write error: {}", e))?;
        self.stdin
            .flush()
            .await
            .map_err(|e| format!("MCP stdin flush error: {}", e))?;

        // Read lines until we get the matching JSON-RPC response ID (skipping notifications)
        for _ in 0..64 {
            let mut resp_line = String::new();
            let read_res = tokio::time::timeout(
                std::time::Duration::from_secs(20),
                self.stdout.read_line(&mut resp_line),
            )
            .await
            .map_err(|_| format!("MCP request '{}' timed out (20s)", method))?
            .map_err(|e| format!("MCP stdout read error: {}", e))?;

            if read_res == 0 {
                return Err("MCP server closed stdout unexpectedly.".to_string());
            }

            let trimmed = resp_line.trim();
            if trimmed.is_empty() {
                continue;
            }

            let Ok(parsed) = serde_json::from_str::<Value>(trimmed) else {
                continue;
            };

            if parsed.get("id").and_then(|v| v.as_u64()) == Some(id) {
                if let Some(err) = parsed.get("error") {
                    return Err(format!("MCP error: {}", err));
                }
                return Ok(parsed.get("result").cloned().unwrap_or(Value::Null));
            }
        }

        Err(format!("Did not receive JSON-RPC response for '{}'", method))
    }

    async fn send_notification(&mut self, method: &str, params: Value) -> Result<(), String> {
        let msg = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params
        });
        let mut line = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| format!("MCP notification error: {}", e))?;
        self.stdin
            .flush()
            .await
            .map_err(|e| format!("MCP flush error: {}", e))
    }

    async fn shutdown(&mut self) {
        let _ = self.child.kill().await;
        let _ = self.child.wait().await;
    }
}

fn mcp_config_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    let base = std::env::var("USERPROFILE").unwrap_or_else(|_| ".".to_string());
    #[cfg(not(target_os = "windows"))]
    let base = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());

    PathBuf::from(base)
        .join(".localgravity")
        .join("mcp_servers.json")
}

fn sanitize_id(raw: &str) -> String {
    raw.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' })
        .collect()
}

pub struct McpState {
    configs: Arc<Mutex<Vec<McpServerConfig>>>,
    live: Arc<Mutex<HashMap<String, LiveMcpProcess>>>,
    errors: Arc<Mutex<HashMap<String, String>>>,
}

impl Default for McpState {
    fn default() -> Self {
        let initial_configs = fs::read_to_string(mcp_config_path())
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<McpServerConfig>>(&s).ok())
            .unwrap_or_default();

        Self {
            configs: Arc::new(Mutex::new(initial_configs)),
            live: Arc::new(Mutex::new(HashMap::new())),
            errors: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

impl McpState {
    async fn persist_configs(&self) {
        let configs = self.configs.lock().await.clone();
        let path = mcp_config_path();
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json_str) = serde_json::to_string_pretty(&configs) {
            let _ = fs::write(path, json_str);
        }
    }

    pub async fn list_statuses(&self) -> Vec<McpServerStatus> {
        let configs = self.configs.lock().await.clone();
        let live = self.live.lock().await;
        let errors = self.errors.lock().await;

        configs
            .into_iter()
            .map(|cfg| {
                let proc_opt = live.get(&cfg.id);
                McpServerStatus {
                    connected: proc_opt.is_some(),
                    tools: proc_opt.map(|p| p.tools.clone()).unwrap_or_default(),
                    last_error: errors.get(&cfg.id).cloned(),
                    config: cfg,
                }
            })
            .collect()
    }

    pub async fn upsert_server(&self, mut config: McpServerConfig) -> Result<Vec<McpServerStatus>, String> {
        if config.id.trim().is_empty() {
            config.id = sanitize_id(&config.name);
        } else {
            config.id = sanitize_id(&config.id);
        }
        if config.id.is_empty() || config.command.trim().is_empty() {
            return Err("MCP server requires a name and command.".to_string());
        }

        {
            let mut guard = self.configs.lock().await;
            if let Some(existing) = guard.iter_mut().find(|c| c.id == config.id) {
                *existing = config;
            } else {
                guard.push(config);
            }
        }
        self.persist_configs().await;
        Ok(self.list_statuses().await)
    }

    pub async fn remove_server(&self, server_id: &str) -> Result<Vec<McpServerStatus>, String> {
        self.disconnect_server(server_id).await?;
        {
            let mut guard = self.configs.lock().await;
            guard.retain(|c| c.id != server_id);
        }
        self.errors.lock().await.remove(server_id);
        self.persist_configs().await;
        Ok(self.list_statuses().await)
    }

    pub async fn connect_server(&self, server_id: &str) -> Result<McpServerStatus, String> {
        let cfg = {
            let guard = self.configs.lock().await;
            guard
                .iter()
                .find(|c| c.id == server_id)
                .cloned()
                .ok_or_else(|| format!("MCP server '{}' not found", server_id))?
        };

        // Disconnect previous instance if running
        self.disconnect_server(server_id).await?;

        let mut cmd = Command::new(&cfg.command);
        cmd.args(&cfg.args)
            .envs(&cfg.env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                let msg = format!("Failed to spawn MCP command '{}': {}", cfg.command, e);
                self.errors.lock().await.insert(cfg.id.clone(), msg.clone());
                return Err(msg);
            }
        };

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed to attach MCP stdin".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to attach MCP stdout".to_string())?;

        let mut proc = LiveMcpProcess {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            next_id: AtomicU64::new(1),
            tools: Vec::new(),
        };

        // MCP JSON-RPC 2.0 Handshake
        let init_res = proc
            .send_request(
                "initialize",
                json!({
                    "protocolVersion": "2024-11-05",
                    "capabilities": {},
                    "clientInfo": {
                        "name": "LocalGravity IDE",
                        "version": "0.1.0"
                    }
                }),
            )
            .await;

        if let Err(err) = init_res {
            proc.shutdown().await;
            self.errors.lock().await.insert(cfg.id.clone(), err.clone());
            return Err(err);
        }

        let _ = proc
            .send_notification("notifications/initialized", json!({}))
            .await;

        // Discover tools exposed by the MCP server
        let list_res = proc.send_request("tools/list", json!({})).await;
        let tools: Vec<McpToolSpec> = match list_res {
            Ok(val) => val
                .get("tools")
                .and_then(|t| t.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|item| {
                            let orig = item.get("name")?.as_str()?.to_string();
                            let desc = item
                                .get("description")
                                .and_then(|d| d.as_str())
                                .unwrap_or("MCP server tool")
                                .to_string();
                            let schema = item
                                .get("inputSchema")
                                .cloned()
                                .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
                            Some(McpToolSpec {
                                server_id: cfg.id.clone(),
                                namespaced_name: format!("mcp__{}__{}", cfg.id, sanitize_id(&orig)),
                                original_name: orig,
                                description: desc,
                                input_schema: schema,
                            })
                        })
                        .collect()
                })
                .unwrap_or_default(),
            Err(err) => {
                proc.shutdown().await;
                self.errors.lock().await.insert(cfg.id.clone(), err.clone());
                return Err(err);
            }
        };

        proc.tools = tools.clone();
        self.errors.lock().await.remove(&cfg.id);
        self.live.lock().await.insert(cfg.id.clone(), proc);

        Ok(McpServerStatus {
            config: cfg,
            connected: true,
            tools,
            last_error: None,
        })
    }

    pub async fn disconnect_server(&self, server_id: &str) -> Result<(), String> {
        let mut live = self.live.lock().await;
        if let Some(mut proc) = live.remove(server_id) {
            proc.shutdown().await;
        }
        Ok(())
    }

    pub async fn shutdown_all(&self) {
        let mut live = self.live.lock().await;
        for (_, mut proc) in live.drain() {
            proc.shutdown().await;
        }
    }

    /// Exports all connected MCP server tools as OpenAI/Qwen/DeepSeek tool schemas.
    pub async fn collect_openai_tool_schemas(&self) -> Vec<Value> {
        let live = self.live.lock().await;
        let mut out = Vec::new();
        for proc in live.values() {
            for t in &proc.tools {
                out.push(json!({
                    "type": "function",
                    "function": {
                        "name": t.namespaced_name,
                        "description": format!("[MCP:{}] {}", t.server_id, t.description),
                        "parameters": t.input_schema
                    }
                }));
            }
        }
        out
    }

    /// Dispatches a namespaced `mcp__<server_id>__<tool>` invocation to its live stdio MCP server.
    pub async fn call_namespaced_tool(
        &self,
        namespaced_name: &str,
        arguments: Value,
    ) -> Result<String, String> {
        let mut live = self.live.lock().await;
        for proc in live.values_mut() {
            if let Some(spec) = proc
                .tools
                .iter()
                .find(|t| t.namespaced_name == namespaced_name)
                .cloned()
            {
                let result = proc
                    .send_request(
                        "tools/call",
                        json!({
                            "name": spec.original_name,
                            "arguments": arguments
                        }),
                    )
                    .await?;

                // Flatten MCP content blocks into readable text for the local LLM
                if let Some(content_arr) = result.get("content").and_then(|c| c.as_array()) {
                    let parts: Vec<String> = content_arr
                        .iter()
                        .filter_map(|block| {
                            block
                                .get("text")
                                .and_then(|t| t.as_str())
                                .map(|s| s.to_string())
                        })
                        .collect();
                    if !parts.is_empty() {
                        return Ok(parts.join("\n"));
                    }
                }
                return Ok(serde_json::to_string_pretty(&result).unwrap_or_default());
            }
        }
        Err(format!("MCP tool '{}' is not connected.", namespaced_name))
    }
}
