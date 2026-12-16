import { Channel, invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import type {
  AgentStreamEvent,
  DownloadProgressEvent,
  FileEntry,
  GgufLaunchConfig,
  HardwareSnapshot,
  HfGgufFile,
  HfRepoSummary,
  LlamaServerStatus,
  LocalGgufEntry,
  McpServerConfig,
  McpServerStatus,
  ModelInfo,
  OllamaPullEvent,
  RagIndexProgressEvent,
  RagSearchHit,
  RagStatusSummary,
  StreamChunkEvent,
  TerminalOutputEvent,
} from '@/types/ide';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface ChatRequestPayload {
  base_url: string;
  api_key?: string | null;
  model: string;
  messages: Array<{ role: string; content: string }>;
  temperature: number;
  max_tokens?: number | null;
}

export interface AgentTaskPayload {
  base_url: string;
  api_key?: string | null;
  model: string;
  workspace_root?: string | null;
  active_file_path?: string | null;
  active_file_content?: string | null;
  goal: string;
  temperature: number;
  max_steps?: number | null;
}

let webAbortController: AbortController | null = null;

export async function fetchHardwareSnapshot(): Promise<HardwareSnapshot> {
  if (!isTauriRuntime()) {
    return {
      ram_used_gb: 11.4,
      ram_total_gb: 32.0,
      cpu_cores: navigator.hardwareConcurrency || 8,
      gpu_backend: 'Web Preview',
      gpu_name: 'Browser Sandbox (Tauri native telemetry offline)',
      vram_used_gb: null,
      vram_total_gb: null,
    };
  }
  return invoke<HardwareSnapshot>('get_hardware_snapshot');
}

export async function listLocalModels(
  baseUrl: string,
  apiKey?: string
): Promise<ModelInfo[]> {
  if (isTauriRuntime()) {
    return invoke<ModelInfo[]>('list_local_models', {
      baseUrl,
      apiKey: apiKey || null,
    });
  }

  const normalized = baseUrl.trim().replace(/\/+$/, '');
  const url = normalized.endsWith('/v1')
    ? `${normalized}/models`
    : `${normalized}/v1/models`;
  const resp = await fetch(url, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} from ${url}`);
  }
  const json = (await resp.json()) as { data?: Array<{ id: string; owned_by?: string }> };
  return (json.data || []).map((m) => ({ id: m.id, owned_by: m.owned_by }));
}

export async function startGgufServer(
  config: GgufLaunchConfig
): Promise<LlamaServerStatus> {
  if (!isTauriRuntime()) {
    throw new Error(
      'Direct GGUF process supervision requires the Tauri desktop runtime (`npm run tauri dev`).'
    );
  }
  return invoke<LlamaServerStatus>('start_gguf_server', { config });
}

export async function stopGgufServer(): Promise<LlamaServerStatus> {
  if (!isTauriRuntime()) {
    return { running: false, base_url: null, model_path: null, pid: null };
  }
  return invoke<LlamaServerStatus>('stop_gguf_server');
}

export async function getGgufServerStatus(): Promise<LlamaServerStatus> {
  if (!isTauriRuntime()) {
    return { running: false, base_url: null, model_path: null, pid: null };
  }
  return invoke<LlamaServerStatus>('get_gguf_server_status');
}

export async function pickGgufFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    multiple: false,
    directory: false,
    title: 'Select Local GGUF Model Weights',
    filters: [{ name: 'GGUF Model', extensions: ['gguf'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickWorkspaceFolder(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    multiple: false,
    directory: true,
    title: 'Open Project Folder',
  });
  return typeof selected === 'string' ? selected : null;
}

export async function listWorkspaceFiles(rootPath: string): Promise<FileEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<FileEntry[]>('workspace_list_files', { rootPath });
}

export async function readWorkspaceFile(path: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('Filesystem read requires Tauri desktop runtime.');
  }
  return invoke<string>('workspace_read_file', { path });
}

export async function writeWorkspaceFile(path: string, content: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('workspace_write_file', { path, content });
}

// ---- PTY Terminal IPC ----

export async function spawnTerminal(
  cwd: string | null,
  cols: number,
  rows: number,
  onOutput: (event: TerminalOutputEvent) => void
): Promise<string> {
  const channel = new Channel<TerminalOutputEvent>();
  channel.onmessage = onOutput;
  return invoke<string>('terminal_spawn', {
    cwd,
    cols,
    rows,
    onOutput: channel,
  });
}

export async function writeTerminal(sessionId: string, data: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('terminal_write', { sessionId, data });
}

export async function resizeTerminal(
  sessionId: string,
  cols: number,
  rows: number
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('terminal_resize', { sessionId, cols, rows });
}

export async function killTerminal(sessionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('terminal_kill', { sessionId });
}

// ---- FIM Autocomplete IPC ----

export async function completeLocalFim(payload: {
  base_url: string;
  api_key?: string | null;
  model: string;
  prefix: string;
  suffix: string;
  max_tokens?: number;
}): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('complete_local_fim', { request: payload });
  }
  return '';
}

export async function ollamaPullModel(
  baseUrl: string,
  model: string,
  onProgress: (event: OllamaPullEvent) => void
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Ollama pull requires desktop runtime.');
  }
  const channel = new Channel<OllamaPullEvent>();
  channel.onmessage = onProgress;
  await invoke<void>('ollama_pull_model', {
    baseUrl,
    model,
    onProgress: channel,
  });
}

// ---- Hugging Face Model Hub IPC ----

export async function hfSearchGguf(query: string): Promise<HfRepoSummary[]> {
  if (isTauriRuntime()) {
    return invoke<HfRepoSummary[]>('hf_search_gguf', { query });
  }
  const resp = await fetch(
    `https://huggingface.co/api/models?search=${encodeURIComponent(
      query || 'Qwen GGUF'
    )}&filter=gguf&sort=downloads&direction=-1&limit=10`
  );
  if (!resp.ok) throw new Error(`HF API HTTP ${resp.status}`);
  const items = (await resp.json()) as Array<{
    id: string;
    downloads?: number;
    likes?: number;
    tags?: string[];
  }>;
  return items.map((i) => ({
    id: i.id,
    downloads: i.downloads ?? 0,
    likes: i.likes ?? 0,
    tags: (i.tags ?? []).slice(0, 6),
  }));
}

export async function hfListGgufFiles(repoId: string): Promise<HfGgufFile[]> {
  if (isTauriRuntime()) {
    return invoke<HfGgufFile[]>('hf_list_gguf_files', { repoId });
  }
  const resp = await fetch(
    `https://huggingface.co/api/models/${repoId}/tree/main?recursive=true`
  );
  if (!resp.ok) throw new Error(`HF Tree HTTP ${resp.status}`);
  const items = (await resp.json()) as Array<{
    type: string;
    path: string;
    size?: number;
    lfs?: { size?: number };
  }>;
  return items
    .filter((i) => i.type === 'file' && i.path.toLowerCase().endsWith('.gguf'))
    .map((i) => {
      const sizeBytes = i.lfs?.size ?? i.size ?? 0;
      const filename = i.path.split('/').pop() ?? i.path;
      const quantMatch = filename.match(/(IQ[1-4]_[A-Z0-9]+|Q[2-8]_[0-9A-Z_]+|F16|BF16)/i);
      return {
        path: i.path,
        filename,
        size_bytes: sizeBytes,
        quant: quantMatch ? quantMatch[0].toUpperCase() : 'GGUF',
        est_vram_gb: (sizeBytes / (1024 ** 3)) * 1.18,
      };
    })
    .sort((a, b) => a.size_bytes - b.size_bytes);
}

export async function hfListLocalModels(modelsDir?: string): Promise<LocalGgufEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<LocalGgufEntry[]>('hf_list_local_models', {
    modelsDir: modelsDir ?? null,
  });
}

export async function hfDownloadGguf(
  downloadId: string,
  repoId: string,
  filePath: string,
  destDir: string | null,
  onProgress: (event: DownloadProgressEvent) => void
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('Resumable GGUF disk downloads require Tauri desktop (`npm run tauri dev`).');
  }
  const channel = new Channel<DownloadProgressEvent>();
  channel.onmessage = onProgress;
  return invoke<string>('hf_download_gguf', {
    downloadId,
    repoId,
    filePath,
    destDir,
    onProgress: channel,
  });
}

export async function hfPauseDownload(downloadId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('hf_pause_download', { downloadId });
}

// ---- Local Code RAG IPC ----

export async function ragIndexWorkspace(
  workspaceRoot: string,
  baseUrl: string,
  apiKey: string | null,
  embeddingModel: string,
  onProgress: (event: RagIndexProgressEvent) => void
): Promise<RagStatusSummary> {
  if (!isTauriRuntime()) {
    const summary: RagStatusSummary = {
      indexed: true,
      workspace_root: workspaceRoot,
      embedding_model: embeddingModel,
      mode: 'lexical_fallback',
      file_count: 2,
      chunk_count: 4,
    };
    onProgress({ type: 'completed', summary });
    return summary;
  }
  const channel = new Channel<RagIndexProgressEvent>();
  channel.onmessage = onProgress;
  return invoke<RagStatusSummary>('rag_index_workspace', {
    workspaceRoot,
    baseUrl,
    apiKey,
    embeddingModel,
    onProgress: channel,
  });
}

export async function ragGetStatus(): Promise<RagStatusSummary> {
  if (!isTauriRuntime()) {
    return { indexed: false, mode: 'none', file_count: 0, chunk_count: 0 };
  }
  return invoke<RagStatusSummary>('rag_get_status');
}

export async function ragSearch(
  baseUrl: string,
  apiKey: string | null,
  query: string,
  topK = 5
): Promise<RagSearchHit[]> {
  if (!isTauriRuntime()) return [];
  return invoke<RagSearchHit[]>('rag_search', {
    baseUrl,
    apiKey,
    query,
    topK,
  });
}

// ---- MCP (Model Context Protocol) IPC ----

export async function mcpListServers(): Promise<McpServerStatus[]> {
  if (!isTauriRuntime()) return [];
  return invoke<McpServerStatus[]>('mcp_list_servers');
}

export async function mcpUpsertServer(config: McpServerConfig): Promise<McpServerStatus[]> {
  if (!isTauriRuntime()) {
    throw new Error('Local stdio MCP servers require Tauri desktop runtime (`npm run tauri dev`).');
  }
  return invoke<McpServerStatus[]>('mcp_upsert_server', { config });
}

export async function mcpRemoveServer(serverId: string): Promise<McpServerStatus[]> {
  if (!isTauriRuntime()) return [];
  return invoke<McpServerStatus[]>('mcp_remove_server', { serverId });
}

export async function mcpConnectServer(serverId: string): Promise<McpServerStatus> {
  if (!isTauriRuntime()) {
    throw new Error('Connecting stdio MCP servers requires Tauri desktop runtime.');
  }
  return invoke<McpServerStatus>('mcp_connect_server', { serverId });
}

export async function mcpDisconnectServer(serverId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('mcp_disconnect_server', { serverId });
}

// ---- Autonomous Agent Loop IPC ----

export async function runAgentTask(
  request: AgentTaskPayload,
  onEvent: (event: AgentStreamEvent) => void
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Native Agent Loop requires Tauri desktop runtime.');
  }
  const channel = new Channel<AgentStreamEvent>();
  channel.onmessage = onEvent;
  await invoke<void>('run_agent_task', {
    request,
    onEvent: channel,
  });
}

export async function resolveAgentArtifact(
  artifactId: string,
  approved: boolean,
  feedback?: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('resolve_agent_artifact', {
    artifactId,
    approved,
    feedback: feedback?.trim() ? feedback.trim() : null,
  });
}

export async function cancelAgentTask(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('cancel_agent_task');
  }
}

export async function cancelLocalChat(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('cancel_local_chat');
    return;
  }
  if (webAbortController) {
    webAbortController.abort();
    webAbortController = null;
  }
}

export async function streamLocalChat(
  request: ChatRequestPayload,
  onEvent: (event: StreamChunkEvent) => void
): Promise<void> {
  if (isTauriRuntime()) {
    const channel = new Channel<StreamChunkEvent>();
    channel.onmessage = onEvent;
    await invoke<void>('stream_local_chat', {
      request,
      onEvent: channel,
    });
    return;
  }

  webAbortController?.abort();
  webAbortController = new AbortController();

  const normalized = request.base_url.trim().replace(/\/+$/, '');
  const url = normalized.endsWith('/v1')
    ? `${normalized}/chat/completions`
    : `${normalized}/v1/chat/completions`;

  const startedAt = performance.now();
  let tokens = 0;

  const response = await fetch(url, {
    method: 'POST',
    signal: webAbortController.signal,
    headers: {
      'Content-Type': 'application/json',
      ...(request.api_key ? { Authorization: `Bearer ${request.api_key}` } : {}),
    },
    body: JSON.stringify({
      model: request.model,
      messages: request.messages,
      temperature: request.temperature,
      max_tokens: request.max_tokens ?? undefined,
      stream: true,
    }),
  });

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    const message = `HTTP ${response.status}: ${text || response.statusText}`;
    onEvent({ type: 'error', message });
    throw new Error(message);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      newlineIdx = buffer.indexOf('\n');

      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') {
        const elapsedMs = performance.now() - startedAt;
        onEvent({
          type: 'done',
          finish_reason: 'stop',
          total_tokens: tokens,
          tokens_per_sec: tokens / Math.max(elapsedMs / 1000, 0.05),
          elapsed_ms: Math.round(elapsedMs),
        });
        return;
      }

      try {
        const parsed = JSON.parse(data) as {
          choices?: Array<{
            delta?: { content?: string; reasoning_content?: string; reasoning?: string };
          }>;
        };
        const delta = parsed.choices?.[0]?.delta;
        const reasoning = delta?.reasoning_content ?? delta?.reasoning;
        if (reasoning) {
          tokens += 1;
          onEvent({ type: 'reasoning_delta', text: reasoning });
        }
        if (delta?.content) {
          tokens += 1;
          onEvent({ type: 'content_delta', text: delta.content });
        }
        if (tokens > 0 && tokens % 5 === 0) {
          const elapsedMs = performance.now() - startedAt;
          onEvent({
            type: 'metrics',
            tokens,
            tokens_per_sec: tokens / Math.max(elapsedMs / 1000, 0.05),
            elapsed_ms: Math.round(elapsedMs),
          });
        }
      } catch {
        // Ignore partial non-JSON comments
      }
    }
  }

  const elapsedMs = performance.now() - startedAt;
  onEvent({
    type: 'done',
    finish_reason: 'stop',
    total_tokens: tokens,
    tokens_per_sec: tokens / Math.max(elapsedMs / 1000, 0.05),
    elapsed_ms: Math.round(elapsedMs),
  });
}

/**
 * Offline ReAct Agent Loop simulation for previewing Tool Traces, <think> streaming,
 * and Unified Diff Artifacts when no local LLM server is active yet.
 */
export async function simulateAgentLoopStream(
  userPrompt: string,
  activeFile: string,
  onEvent: (event: AgentStreamEvent) => void
): Promise<void> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  onEvent({ type: 'step_started', step: 1, max_steps: 8 });

  const thinkChunks = [
    '<th',
    'ink>\n',
    `Goal: "${userPrompt.slice(0, 72)}"\n`,
    `1. Searching workspace for relevant symbols near ${activeFile}.\n`,
    '2. Reading target implementation before constructing a minimal Unified Diff.\n',
    '</thi',
    'nk>\n',
  ];

  for (const chunk of thinkChunks) {
    await wait(55);
    onEvent({ type: 'content_delta', text: chunk });
  }

  onEvent({
    type: 'tool_started',
    call_id: 'demo-call-1',
    name: 'search_code',
    arguments_preview: '{"query":"executePlannedStep"}',
  });
  await wait(240);
  onEvent({
    type: 'tool_finished',
    call_id: 'demo-call-1',
    name: 'search_code',
    ok: true,
    output_preview: `${activeFile}:10: export async function executePlannedStep(step: AgentStep)`,
    duration_ms: 14,
  });

  onEvent({
    type: 'tool_started',
    call_id: 'demo-call-2',
    name: 'read_file',
    arguments_preview: `{"path":"${activeFile}","start_line":1,"end_line":24}`,
  });
  await wait(200);
  onEvent({
    type: 'tool_finished',
    call_id: 'demo-call-2',
    name: 'read_file',
    ok: true,
    output_preview: `Read 21 lines from ${activeFile}`,
    duration_ms: 6,
  });

  onEvent({
    type: 'artifact_pending',
    artifact_id: `demo-diff-${Date.now()}`,
    kind: 'diff_preview',
    title: `Edit ${activeFile}`,
    summary: 'Demo Diff Artifact (локальный LLM не запущен — подключите Ollama/GGUF в Local LLM).',
    files: [activeFile],
    body: [
      `--- a/${activeFile}`,
      `+++ b/${activeFile}`,
      '@@ -10,6 +10,9 @@ export async function executePlannedStep(step: AgentStep): Promise<string> {',
      '   if (step.requiresApproval) {',
      '     return `[Artifact Gate] Waiting for user approval on step ${step.id}`;',
      '   }',
      '+  if (!step.toolCall) {',
      '+    return `[Thought] ${step.thought}`;',
      '+  }',
      '-  if (!step.toolCall) {',
      '-    return step.thought;',
      '-  }',
      '   return `Executed tool ${step.toolCall.name} locally.`;',
      ' }',
    ].join('\n'),
  });

  const answerChunks = [
    'Локальный LLM-сервер не обнаружен на `localhost`, поэтому запущен **Demo Agent Loop**.\n\n',
    'Выполнены локальные инструменты `search_code` и `read_file`, а выше сформирован **Diff Preview Artifact** — нажмите **Approve & Apply** или **Reject / Revise** для проверки цикла одобрения.',
  ];
  for (const chunk of answerChunks) {
    await wait(60);
    onEvent({ type: 'content_delta', text: chunk });
  }

  onEvent({
    type: 'metrics',
    tokens: 94,
    tokens_per_sec: 48.2,
    elapsed_ms: 1950,
  });
  onEvent({ type: 'done', steps_completed: 1, summary: 'Demo Agent Loop complete.' });
}
