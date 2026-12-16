use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

use crate::llm::{GgufLaunchConfig, LlamaServerStatus};

#[derive(Default)]
pub struct ManagedLlamaServer {
    child: Option<Child>,
    port: Option<u16>,
    model_path: Option<String>,
}

impl ManagedLlamaServer {
    pub fn status(&mut self) -> LlamaServerStatus {
        let mut running = false;
        let mut pid = None;

        if let Some(child) = self.child.as_mut() {
            match child.try_wait() {
                Ok(None) => {
                    running = true;
                    pid = child.id();
                }
                _ => {
                    self.child = None;
                    self.port = None;
                    self.model_path = None;
                }
            }
        }

        LlamaServerStatus {
            running,
            base_url: self
                .port
                .filter(|_| running)
                .map(|p| format!("http://127.0.0.1:{}/v1", p)),
            model_path: self.model_path.clone().filter(|_| running),
            pid,
        }
    }

    pub async fn stop(&mut self) -> Result<(), String> {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
        self.port = None;
        self.model_path = None;
        Ok(())
    }

    pub async fn start(
        &mut self,
        http_client: &reqwest::Client,
        cfg: GgufLaunchConfig,
    ) -> Result<LlamaServerStatus, String> {
        if cfg.model_path.trim().is_empty() || !Path::new(&cfg.model_path).exists() {
            return Err(format!(
                "GGUF model file not found: '{}'",
                cfg.model_path
            ));
        }

        // Stop any existing managed instance first
        self.stop().await?;

        let binary = if cfg.server_binary.trim().is_empty() {
            "llama-server".to_string()
        } else {
            cfg.server_binary.trim().to_string()
        };

        let mut cmd = Command::new(&binary);
        cmd.arg("--model")
            .arg(&cfg.model_path)
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(cfg.port.to_string())
            .arg("--ctx-size")
            .arg(cfg.ctx_size.to_string())
            .arg("--jinja")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if cfg.gpu_layers < 0 {
            cmd.arg("--n-gpu-layers").arg("999");
        } else {
            cmd.arg("--n-gpu-layers").arg(cfg.gpu_layers.to_string());
        }

        if cfg.flash_attn {
            cmd.arg("--flash-attn");
        }

        if !cfg.kv_cache_type.is_empty() && cfg.kv_cache_type != "f16" {
            cmd.arg("--cache-type-k")
                .arg(&cfg.kv_cache_type)
                .arg("--cache-type-v")
                .arg(&cfg.kv_cache_type);
        }

        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "Failed to spawn '{}': {}. Ensure llama.cpp (llama-server) is installed and on PATH or configure its path.",
                binary, e
            )
        })?;

        // Drain stderr in background so the pipe buffer never blocks llama-server
        let last_err = std::sync::Arc::new(tokio::sync::Mutex::new(String::new()));
        if let Some(stderr) = child.stderr.take() {
            let err_sink = last_err.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let mut guard = err_sink.lock().await;
                    *guard = line;
                }
            });
        }

        self.child = Some(child);
        self.port = Some(cfg.port);
        self.model_path = Some(cfg.model_path.clone());

        // Poll /health until model weights are loaded or process terminates
        let health_url = format!("http://127.0.0.1:{}/health", cfg.port);
        for _ in 0..120 {
            if let Some(c) = self.child.as_mut() {
                if let Ok(Some(exit_status)) = c.try_wait() {
                    let detail = last_err.lock().await.clone();
                    self.child = None;
                    self.port = None;
                    self.model_path = None;
                    return Err(format!(
                        "llama-server exited early ({}): {}",
                        exit_status, detail
                    ));
                }
            }

            if let Ok(resp) = http_client.get(&health_url).send().await {
                if resp.status().is_success() {
                    return Ok(self.status());
                }
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }

        self.stop().await?;
        Err("Timed out waiting for llama-server /health readiness (60s).".to_string())
    }
}
