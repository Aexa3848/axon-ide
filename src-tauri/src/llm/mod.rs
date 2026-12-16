pub mod client;
pub mod llama_process;

use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::{watch, Mutex};

use crate::llm::llama_process::ManagedLlamaServer;

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackendMode {
    Endpoint,
    GgufLocal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GgufLaunchConfig {
    /// Path to `llama-server` executable (defaults to `llama-server` on PATH)
    pub server_binary: String,
    /// Absolute path to the local `.gguf` weights file
    pub model_path: String,
    /// Port to bind `127.0.0.1:<port>`
    pub port: u16,
    /// Context length (4096 .. 131072)
    pub ctx_size: u32,
    /// Number of transformer layers offloaded to GPU (-1 = all, 0 = CPU only)
    pub gpu_layers: i32,
    /// Enable Flash Attention (`--flash-attn`)
    pub flash_attn: bool,
    /// KV-cache quantization (`f16`, `q8_0`, `q4_0`)
    pub kv_cache_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatStreamRequest {
    pub base_url: String,
    pub api_key: Option<String>,
    pub model: String,
    pub messages: Vec<ChatMessage>,
    pub temperature: f32,
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FimCompletionRequest {
    pub base_url: String,
    pub api_key: Option<String>,
    pub model: String,
    pub prefix: String,
    pub suffix: String,
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelInfo {
    pub id: String,
    pub owned_by: Option<String>,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum StreamChunkEvent {
    ReasoningDelta {
        text: String,
    },
    ContentDelta {
        text: String,
    },
    Metrics {
        tokens: u64,
        tokens_per_sec: f64,
        elapsed_ms: u64,
    },
    Done {
        finish_reason: Option<String>,
        total_tokens: u64,
        tokens_per_sec: f64,
        elapsed_ms: u64,
    },
    Error {
        message: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlamaServerStatus {
    pub running: bool,
    pub base_url: Option<String>,
    pub model_path: Option<String>,
    pub pid: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum OllamaPullEvent {
    Progress {
        model: String,
        status: String,
        completed: u64,
        total: u64,
        percent: f64,
    },
    Completed {
        model: String,
    },
    Error {
        model: String,
        message: String,
    },
}

pub struct LlmState {
    pub http_client: reqwest::Client,
    pub llama_server: Arc<Mutex<ManagedLlamaServer>>,
    pub cancel_tx: Arc<Mutex<Option<watch::Sender<bool>>>>,
}

impl Default for LlmState {
    fn default() -> Self {
        let http_client = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(10))
            .build()
            .expect("failed to build reqwest HTTP client");

        Self {
            http_client,
            llama_server: Arc::new(Mutex::new(ManagedLlamaServer::default())),
            cancel_tx: Arc::new(Mutex::new(None)),
        }
    }
}
