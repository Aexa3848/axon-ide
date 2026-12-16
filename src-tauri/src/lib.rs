mod agent;
mod hardware;
mod hub;
mod llm;
mod mcp;
mod rag;
mod terminal;
mod workspace;

use tauri::ipc::Channel;
use tauri::{Manager, RunEvent, State};
use tokio::sync::watch;

use crate::agent::{
    loop_engine, AgentState, AgentStreamEvent, AgentTaskRequest, ArtifactDecision,
};
use crate::hardware::{collect_hardware_snapshot, HardwareSnapshot};
use crate::hub::{
    download_gguf_resumable, list_local_gguf_files, list_repo_gguf_files, search_gguf_repos,
    DownloadProgressEvent, HfGgufFile, HfRepoSummary, HubState, LocalGgufEntry,
};
use crate::llm::{
    client, ChatStreamRequest, FimCompletionRequest, GgufLaunchConfig, LlamaServerStatus,
    LlmState, ModelInfo, OllamaPullEvent, StreamChunkEvent,
};
use crate::mcp::{McpServerConfig, McpServerStatus, McpState};
use crate::rag::{
    index_workspace, semantic_search, RagIndexProgressEvent, RagSearchHit, RagState,
    RagStatusSummary,
};
use crate::terminal::{
    execute_captured_command, CapturedCommandOutput, TerminalOutputEvent, TerminalState,
};
use crate::workspace::{list_workspace_tree, read_text_file, write_text_file, FileEntry};

#[tauri::command]
async fn get_hardware_snapshot() -> Result<HardwareSnapshot, String> {
    Ok(collect_hardware_snapshot())
}

#[tauri::command]
async fn list_local_models(
    state: State<'_, LlmState>,
    base_url: String,
    api_key: Option<String>,
) -> Result<Vec<ModelInfo>, String> {
    client::fetch_models(&state.http_client, &base_url, api_key.as_deref()).await
}

#[tauri::command]
async fn start_gguf_server(
    state: State<'_, LlmState>,
    config: GgufLaunchConfig,
) -> Result<LlamaServerStatus, String> {
    let mut server = state.llama_server.lock().await;
    server.start(&state.http_client, config).await
}

#[tauri::command]
async fn stop_gguf_server(state: State<'_, LlmState>) -> Result<LlamaServerStatus, String> {
    let mut server = state.llama_server.lock().await;
    server.stop().await?;
    Ok(server.status())
}

#[tauri::command]
async fn get_gguf_server_status(state: State<'_, LlmState>) -> Result<LlamaServerStatus, String> {
    let mut server = state.llama_server.lock().await;
    Ok(server.status())
}

#[tauri::command]
async fn stream_local_chat(
    state: State<'_, LlmState>,
    request: ChatStreamRequest,
    on_event: Channel<StreamChunkEvent>,
) -> Result<(), String> {
    let (tx, rx) = watch::channel(false);
    {
        let mut guard = state.cancel_tx.lock().await;
        if let Some(prev) = guard.replace(tx) {
            let _ = prev.send(true);
        }
    }

    let result = client::stream_chat_completion(&state.http_client, request, on_event, rx).await;

    let mut guard = state.cancel_tx.lock().await;
    *guard = None;
    result
}

#[tauri::command]
async fn cancel_local_chat(state: State<'_, LlmState>) -> Result<(), String> {
    let guard = state.cancel_tx.lock().await;
    if let Some(tx) = guard.as_ref() {
        let _ = tx.send(true);
    }
    Ok(())
}

#[tauri::command]
async fn complete_local_fim(
    state: State<'_, LlmState>,
    request: FimCompletionRequest,
) -> Result<String, String> {
    client::complete_fim(&state.http_client, request).await
}

#[tauri::command]
async fn ollama_pull_model(
    state: State<'_, LlmState>,
    base_url: String,
    model: String,
    on_progress: Channel<OllamaPullEvent>,
) -> Result<(), String> {
    client::pull_ollama_model(&state.http_client, &base_url, model, on_progress).await
}

// ---- Hugging Face Model Hub Commands ----

#[tauri::command]
async fn hf_search_gguf(
    llm_state: State<'_, LlmState>,
    query: String,
) -> Result<Vec<HfRepoSummary>, String> {
    search_gguf_repos(&llm_state.http_client, &query).await
}

#[tauri::command]
async fn hf_list_gguf_files(
    llm_state: State<'_, LlmState>,
    repo_id: String,
) -> Result<Vec<HfGgufFile>, String> {
    list_repo_gguf_files(&llm_state.http_client, &repo_id).await
}

#[tauri::command]
async fn hf_list_local_models(models_dir: Option<String>) -> Result<Vec<LocalGgufEntry>, String> {
    list_local_gguf_files(models_dir.as_deref())
}

#[tauri::command]
async fn hf_download_gguf(
    llm_state: State<'_, LlmState>,
    hub_state: State<'_, HubState>,
    download_id: String,
    repo_id: String,
    file_path: String,
    dest_dir: Option<String>,
    on_progress: Channel<DownloadProgressEvent>,
) -> Result<String, String> {
    download_gguf_resumable(
        &llm_state.http_client,
        &hub_state,
        download_id,
        repo_id,
        file_path,
        dest_dir,
        on_progress,
    )
    .await
}

#[tauri::command]
async fn hf_pause_download(
    hub_state: State<'_, HubState>,
    download_id: String,
) -> Result<(), String> {
    hub_state.pause_download(&download_id).await
}

// ---- Local Code RAG Commands ----

#[tauri::command]
async fn rag_index_workspace(
    llm_state: State<'_, LlmState>,
    rag_state: State<'_, RagState>,
    workspace_root: String,
    base_url: String,
    api_key: Option<String>,
    embedding_model: String,
    on_progress: Channel<RagIndexProgressEvent>,
) -> Result<RagStatusSummary, String> {
    index_workspace(
        &llm_state.http_client,
        &rag_state,
        workspace_root,
        base_url,
        api_key,
        embedding_model,
        on_progress,
    )
    .await
}

#[tauri::command]
async fn rag_get_status(rag_state: State<'_, RagState>) -> Result<RagStatusSummary, String> {
    Ok(rag_state.status().await)
}

#[tauri::command]
async fn rag_search(
    llm_state: State<'_, LlmState>,
    rag_state: State<'_, RagState>,
    base_url: String,
    api_key: Option<String>,
    query: String,
    top_k: Option<usize>,
) -> Result<Vec<RagSearchHit>, String> {
    semantic_search(
        &llm_state.http_client,
        &rag_state,
        &base_url,
        api_key.as_deref(),
        &query,
        top_k.unwrap_or(5),
    )
    .await
}

// ---- MCP (Model Context Protocol) Commands ----

#[tauri::command]
async fn mcp_list_servers(mcp_state: State<'_, McpState>) -> Result<Vec<McpServerStatus>, String> {
    Ok(mcp_state.list_statuses().await)
}

#[tauri::command]
async fn mcp_upsert_server(
    mcp_state: State<'_, McpState>,
    config: McpServerConfig,
) -> Result<Vec<McpServerStatus>, String> {
    mcp_state.upsert_server(config).await
}

#[tauri::command]
async fn mcp_remove_server(
    mcp_state: State<'_, McpState>,
    server_id: String,
) -> Result<Vec<McpServerStatus>, String> {
    mcp_state.remove_server(&server_id).await
}

#[tauri::command]
async fn mcp_connect_server(
    mcp_state: State<'_, McpState>,
    server_id: String,
) -> Result<McpServerStatus, String> {
    mcp_state.connect_server(&server_id).await
}

#[tauri::command]
async fn mcp_disconnect_server(
    mcp_state: State<'_, McpState>,
    server_id: String,
) -> Result<(), String> {
    mcp_state.disconnect_server(&server_id).await
}

// ---- Autonomous Agent Loop Commands ----

#[tauri::command]
async fn run_agent_task(
    llm_state: State<'_, LlmState>,
    agent_state: State<'_, AgentState>,
    rag_state: State<'_, RagState>,
    mcp_state: State<'_, McpState>,
    request: AgentTaskRequest,
    on_event: Channel<AgentStreamEvent>,
) -> Result<(), String> {
    let (tx, rx) = watch::channel(false);
    {
        let mut guard = agent_state.cancel_tx.lock().await;
        if let Some(prev) = guard.replace(tx) {
            let _ = prev.send(true);
        }
    }

    let result = loop_engine::run_agent_loop(
        &llm_state.http_client,
        &agent_state,
        &rag_state,
        &mcp_state,
        request,
        on_event,
        rx,
    )
    .await;

    let mut guard = agent_state.cancel_tx.lock().await;
    *guard = None;
    result
}

#[tauri::command]
async fn resolve_agent_artifact(
    agent_state: State<'_, AgentState>,
    artifact_id: String,
    approved: bool,
    feedback: Option<String>,
) -> Result<(), String> {
    agent_state
        .resolve_approval(&artifact_id, ArtifactDecision { approved, feedback })
        .await
}

#[tauri::command]
async fn cancel_agent_task(agent_state: State<'_, AgentState>) -> Result<(), String> {
    agent_state.cancel_active().await;
    Ok(())
}

// ---- PTY Terminal Commands ----

#[tauri::command]
async fn terminal_spawn(
    terminal_state: State<'_, TerminalState>,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    on_output: Channel<TerminalOutputEvent>,
) -> Result<String, String> {
    terminal_state.spawn(cwd, cols, rows, on_output)
}

#[tauri::command]
async fn terminal_write(
    terminal_state: State<'_, TerminalState>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    terminal_state.write(&session_id, &data)
}

#[tauri::command]
async fn terminal_resize(
    terminal_state: State<'_, TerminalState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    terminal_state.resize(&session_id, cols, rows)
}

#[tauri::command]
async fn terminal_kill(
    terminal_state: State<'_, TerminalState>,
    session_id: String,
) -> Result<(), String> {
    terminal_state.kill(&session_id)
}

#[tauri::command]
async fn terminal_run_captured(
    cwd: String,
    command: String,
    timeout_secs: Option<u64>,
) -> Result<CapturedCommandOutput, String> {
    execute_captured_command(&cwd, &command, timeout_secs.unwrap_or(60)).await
}

// ---- Workspace Commands ----

#[tauri::command]
async fn workspace_list_files(root_path: String) -> Result<Vec<FileEntry>, String> {
    list_workspace_tree(&root_path)
}

#[tauri::command]
async fn workspace_read_file(path: String) -> Result<String, String> {
    read_text_file(&path)
}

#[tauri::command]
async fn workspace_write_file(path: String, content: String) -> Result<(), String> {
    write_text_file(&path, &content)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(LlmState::default())
        .manage(AgentState::default())
        .manage(TerminalState::default())
        .manage(HubState::default())
        .manage(RagState::default())
        .manage(McpState::default())
        .invoke_handler(tauri::generate_handler![
            get_hardware_snapshot,
            list_local_models,
            start_gguf_server,
            stop_gguf_server,
            get_gguf_server_status,
            stream_local_chat,
            cancel_local_chat,
            complete_local_fim,
            ollama_pull_model,
            hf_search_gguf,
            hf_list_gguf_files,
            hf_list_local_models,
            hf_download_gguf,
            hf_pause_download,
            rag_index_workspace,
            rag_get_status,
            rag_search,
            mcp_list_servers,
            mcp_upsert_server,
            mcp_remove_server,
            mcp_connect_server,
            mcp_disconnect_server,
            run_agent_task,
            resolve_agent_artifact,
            cancel_agent_task,
            terminal_spawn,
            terminal_write,
            terminal_resize,
            terminal_kill,
            terminal_run_captured,
            workspace_list_files,
            workspace_read_file,
            workspace_write_file
        ])
        .build(tauri::generate_context!())
        .expect("error while building LocalGravity Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let term_state = app_handle.state::<TerminalState>();
            term_state.kill_all();

            let llm_state = app_handle.state::<LlmState>();
            let server = llm_state.llama_server.clone();
            let mcp_state = app_handle.state::<McpState>();
            tauri::async_runtime::block_on(async move {
                mcp_state.shutdown_all().await;
                let mut guard = server.lock().await;
                let _ = guard.stop().await;
            });
        }
    });
}
