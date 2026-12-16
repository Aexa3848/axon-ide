pub mod loop_engine;
pub mod tools;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{oneshot, watch, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentTaskRequest {
    pub base_url: String,
    pub api_key: Option<String>,
    pub model: String,
    pub workspace_root: Option<String>,
    pub active_file_path: Option<String>,
    pub active_file_content: Option<String>,
    pub goal: String,
    pub temperature: f32,
    pub max_steps: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtifactDecision {
    pub approved: bool,
    pub feedback: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AgentStreamEvent {
    StepStarted {
        step: usize,
        max_steps: usize,
    },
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
    ToolStarted {
        call_id: String,
        name: String,
        arguments_preview: String,
    },
    ToolFinished {
        call_id: String,
        name: String,
        ok: bool,
        output_preview: String,
        duration_ms: u64,
    },
    ArtifactPending {
        artifact_id: String,
        kind: String, // "diff_preview" | "command_approval" | "implementation_plan" | "terminal_log"
        title: String,
        summary: String,
        files: Vec<String>,
        body: String,
    },
    ArtifactResolved {
        artifact_id: String,
        status: String, // "approved" | "rejected"
    },
    FileModified {
        path: String,
    },
    Done {
        steps_completed: usize,
        summary: String,
    },
    Error {
        message: String,
    },
}

#[derive(Default)]
pub struct AgentState {
    pub pending_approvals: Arc<Mutex<HashMap<String, oneshot::Sender<ArtifactDecision>>>>,
    pub cancel_tx: Arc<Mutex<Option<watch::Sender<bool>>>>,
}

impl AgentState {
    pub async fn register_approval_gate(
        &self,
        artifact_id: String,
    ) -> oneshot::Receiver<ArtifactDecision> {
        let (tx, rx) = oneshot::channel();
        let mut guard = self.pending_approvals.lock().await;
        guard.insert(artifact_id, tx);
        rx
    }

    pub async fn resolve_approval(
        &self,
        artifact_id: &str,
        decision: ArtifactDecision,
    ) -> Result<(), String> {
        let mut guard = self.pending_approvals.lock().await;
        let tx = guard
            .remove(artifact_id)
            .ok_or_else(|| format!("No pending artifact gate for '{}'", artifact_id))?;
        tx.send(decision)
            .map_err(|_| "Agent loop already exited before receiving decision".to_string())
    }

    pub async fn cancel_active(&self) {
        if let Some(tx) = self.cancel_tx.lock().await.as_ref() {
            let _ = tx.send(true);
        }
        // Unblock any pending approval gates cleanly as rejected
        let mut gates = self.pending_approvals.lock().await;
        for (_, tx) in gates.drain() {
            let _ = tx.send(ArtifactDecision {
                approved: false,
                feedback: Some("Cancelled by user".to_string()),
            });
        }
    }
}
