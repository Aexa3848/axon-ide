use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tokio::process::Command as TokioCommand;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TerminalOutputEvent {
    Data { chunk: String },
    Exit { code: Option<u32> },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapturedCommandOutput {
    pub command: String,
    pub cwd: String,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub timed_out: bool,
    pub duration_ms: u64,
}

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

#[derive(Default)]
pub struct TerminalState {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
}

impl TerminalState {
    pub fn spawn(
        &self,
        cwd: Option<String>,
        cols: u16,
        rows: u16,
        on_output: Channel<TerminalOutputEvent>,
    ) -> Result<String, String> {
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(4),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to open PTY: {}", e))?;

        #[cfg(target_os = "windows")]
        let mut cmd = CommandBuilder::new("powershell.exe");
        #[cfg(target_os = "windows")]
        cmd.arg("-NoLogo");

        #[cfg(not(target_os = "windows"))]
        let mut cmd = {
            let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string());
            CommandBuilder::new(shell)
        };

        if let Some(dir) = cwd.as_deref().filter(|d| !d.trim().is_empty()) {
            if Path::new(dir).exists() {
                cmd.cwd(dir);
            }
        }

        cmd.env("TERM", "xterm-256color");

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Failed to spawn shell in PTY: {}", e))?;

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Failed to clone PTY reader: {}", e))?;

        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Failed to obtain PTY writer: {}", e))?;

        let session_id = Uuid::new_v4().to_string();
        {
            let mut map = self
                .sessions
                .lock()
                .map_err(|_| "Terminal mutex poisoned".to_string())?;
            map.insert(
                session_id.clone(),
                PtySession {
                    master: pair.master,
                    writer,
                    child,
                },
            );
        }

        // Stream PTY bytes on a dedicated blocking thread
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => {
                        let _ = on_output.send(TerminalOutputEvent::Exit { code: Some(0) });
                        break;
                    }
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                        if on_output.send(TerminalOutputEvent::Data { chunk }).is_err() {
                            break;
                        }
                    }
                    Err(_) => {
                        let _ = on_output.send(TerminalOutputEvent::Exit { code: None });
                        break;
                    }
                }
            }
        });

        Ok(session_id)
    }

    pub fn write(&self, session_id: &str, data: &str) -> Result<(), String> {
        let mut map = self
            .sessions
            .lock()
            .map_err(|_| "Terminal mutex poisoned".to_string())?;
        let session = map
            .get_mut(session_id)
            .ok_or_else(|| format!("Terminal session '{}' not found", session_id))?;
        session
            .writer
            .write_all(data.as_bytes())
            .map_err(|e| format!("PTY write failed: {}", e))?;
        session
            .writer
            .flush()
            .map_err(|e| format!("PTY flush failed: {}", e))
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let map = self
            .sessions
            .lock()
            .map_err(|_| "Terminal mutex poisoned".to_string())?;
        let session = map
            .get(session_id)
            .ok_or_else(|| format!("Terminal session '{}' not found", session_id))?;
        session
            .master
            .resize(PtySize {
                rows: rows.max(4),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("PTY resize failed: {}", e))
    }

    pub fn kill(&self, session_id: &str) -> Result<(), String> {
        let mut map = self
            .sessions
            .lock()
            .map_err(|_| "Terminal mutex poisoned".to_string())?;
        if let Some(mut session) = map.remove(session_id) {
            let _ = session.child.kill();
        }
        Ok(())
    }

    pub fn kill_all(&self) {
        if let Ok(mut map) = self.sessions.lock() {
            for (_, mut session) in map.drain() {
                let _ = session.child.kill();
            }
        }
    }
}

/// Runs a non-interactive shell command for the Agent Loop with stdout/stderr/exit_code capture
/// and a hard timeout so hung builds or watchers never stall the agent.
pub async fn execute_captured_command(
    cwd: &str,
    command: &str,
    timeout_secs: u64,
) -> Result<CapturedCommandOutput, String> {
    let started = Instant::now();

    #[cfg(target_os = "windows")]
    let mut cmd = {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut c = TokioCommand::new("powershell.exe");
        c.args(["-NoProfile", "-NonInteractive", "-Command", command]);
        c.creation_flags(CREATE_NO_WINDOW);
        c
    };

    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = TokioCommand::new("sh");
        c.args(["-c", command]);
        c
    };

    if !cwd.trim().is_empty() && Path::new(cwd).exists() {
        cmd.current_dir(cwd);
    }

    cmd.kill_on_drop(true);

    let output_res = tokio::time::timeout(
        Duration::from_secs(timeout_secs.clamp(5, 300)),
        cmd.output(),
    )
    .await;

    let duration_ms = started.elapsed().as_millis() as u64;

    match output_res {
        Ok(Ok(output)) => {
            let stdout = truncate_output(String::from_utf8_lossy(&output.stdout).to_string(), 16_000);
            let stderr = truncate_output(String::from_utf8_lossy(&output.stderr).to_string(), 16_000);
            let exit_code = output.status.code().unwrap_or(-1);
            Ok(CapturedCommandOutput {
                command: command.to_string(),
                cwd: cwd.to_string(),
                stdout,
                stderr,
                exit_code,
                timed_out: false,
                duration_ms,
            })
        }
        Ok(Err(e)) => Err(format!("Failed to execute command '{}': {}", command, e)),
        Err(_) => Ok(CapturedCommandOutput {
            command: command.to_string(),
            cwd: cwd.to_string(),
            stdout: String::new(),
            stderr: format!("Command timed out after {} seconds.", timeout_secs),
            exit_code: 124,
            timed_out: true,
            duration_ms,
        }),
    }
}

fn truncate_output(text: String, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text;
    }
    let truncated: String = text.chars().take(max_chars).collect();
    format!("{}\n... [truncated to {} chars]", truncated, max_chars)
}
