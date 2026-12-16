export type ViewMode = 'editor' | 'mission_control';
export type AgentInteractionMode = 'ask' | 'plan' | 'agent';
export type LlmBackendMode = 'endpoint' | 'gguf_local';
export type EndpointPreset = 'ollama' | 'lmstudio' | 'vllm' | 'custom';

export interface GgufLaunchConfig {
  server_binary: string;
  model_path: string;
  port: number;
  ctx_size: number;
  gpu_layers: number;
  flash_attn: boolean;
  kv_cache_type: 'f16' | 'q8_0' | 'q4_0';
}

export interface LlamaServerStatus {
  running: boolean;
  base_url: string | null;
  model_path: string | null;
  pid: number | null;
}

export interface ModelInfo {
  id: string;
  owned_by?: string | null;
  size_bytes?: number | null;
}

export interface HardwareSnapshot {
  ram_used_gb: number;
  ram_total_gb: number;
  cpu_cores: number;
  gpu_backend: string;
  gpu_name?: string | null;
  vram_used_gb?: number | null;
  vram_total_gb?: number | null;
}

export interface FileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  children?: FileEntry[] | null;
}

export interface EditorTab {
  id: string;
  name: string;
  path: string;
  language: string;
  content: string;
  isDirty: boolean;
  isVirtual?: boolean;
}

export type ArtifactStatus = 'pending' | 'approved' | 'rejected' | 'info';
export type ArtifactKind =
  | 'implementation_plan'
  | 'diff_preview'
  | 'command_approval'
  | 'terminal_log';

export interface ArtifactCard {
  id: string;
  kind: ArtifactKind;
  title: string;
  summary: string;
  files?: string[];
  body: string;
  status: ArtifactStatus;
  /** True when backed by a live Rust oneshot approval gate */
  isLiveGate?: boolean;
  createdAt: number;
}

export interface ToolExecutionTrace {
  callId: string;
  name: string;
  argumentsPreview: string;
  status: 'running' | 'success' | 'error';
  outputPreview?: string;
  durationMs?: number;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinking: string;
  isThinking: boolean;
  isStreaming: boolean;
  thinkingDurationMs?: number;
  tokensPerSec?: number;
  totalTokens?: number;
  stepInfo?: { current: number; max: number };
  attachedFile?: string;
  toolTraces?: ToolExecutionTrace[];
  artifacts?: ArtifactCard[];
  error?: string;
  createdAt: number;
}

export type StreamChunkEvent =
  | { type: 'reasoning_delta'; text: string }
  | { type: 'content_delta'; text: string }
  | { type: 'metrics'; tokens: number; tokens_per_sec: number; elapsed_ms: number }
  | {
      type: 'done';
      finish_reason?: string | null;
      total_tokens: number;
      tokens_per_sec: number;
      elapsed_ms: number;
    }
  | { type: 'error'; message: string };

export type AgentStreamEvent =
  | { type: 'step_started'; step: number; max_steps: number }
  | { type: 'reasoning_delta'; text: string }
  | { type: 'content_delta'; text: string }
  | { type: 'metrics'; tokens: number; tokens_per_sec: number; elapsed_ms: number }
  | { type: 'tool_started'; call_id: string; name: string; arguments_preview: string }
  | {
      type: 'tool_finished';
      call_id: string;
      name: string;
      ok: boolean;
      output_preview: string;
      duration_ms: number;
    }
  | {
      type: 'artifact_pending';
      artifact_id: string;
      kind: ArtifactKind;
      title: string;
      summary: string;
      files: string[];
      body: string;
    }
  | { type: 'artifact_resolved'; artifact_id: string; status: 'approved' | 'rejected' }
  | { type: 'file_modified'; path: string }
  | { type: 'done'; steps_completed: number; summary: string }
  | { type: 'error'; message: string };

export type TerminalOutputEvent =
  | { type: 'data'; chunk: string }
  | { type: 'exit'; code?: number | null };

export type OllamaPullEvent =
  | {
      type: 'progress';
      model: string;
      status: string;
      completed: number;
      total: number;
      percent: number;
    }
  | { type: 'completed'; model: string }
  | { type: 'error'; model: string; message: string };

export interface ModelRoleRouting {
  enabled: boolean;
  plannerModel: string;
  coderModel: string;
  fimModel: string;
  fimEnabled: boolean;
  embeddingModel: string;
}

export interface HfRepoSummary {
  id: string;
  downloads: number;
  likes: number;
  tags: string[];
}

export interface HfGgufFile {
  path: string;
  filename: string;
  size_bytes: number;
  quant: string;
  est_vram_gb: number;
}

export interface LocalGgufEntry {
  filename: string;
  path: string;
  size_bytes: number;
  is_partial: boolean;
}

export type DownloadProgressEvent =
  | {
      type: 'progress';
      download_id: string;
      filename: string;
      downloaded_bytes: number;
      total_bytes: number;
      percent: number;
      speed_mbps: number;
    }
  | { type: 'paused'; download_id: string; downloaded_bytes: number }
  | { type: 'completed'; download_id: string; file_path: string; total_bytes: number }
  | { type: 'error'; download_id: string; message: string };

export interface RagStatusSummary {
  indexed: boolean;
  workspace_root?: string | null;
  embedding_model?: string | null;
  mode: string;
  file_count: number;
  chunk_count: number;
}

export interface RagSearchHit {
  file_path: string;
  start_line: number;
  end_line: number;
  score: number;
  snippet: string;
}

export type RagIndexProgressEvent =
  | {
      type: 'progress';
      processed_files: number;
      total_files: number;
      chunks_indexed: number;
      current_file: string;
    }
  | { type: 'completed'; summary: RagStatusSummary }
  | { type: 'error'; message: string };

export interface McpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  enabled: boolean;
}

export interface McpToolSpec {
  server_id: string;
  namespaced_name: string;
  original_name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface McpServerStatus {
  config: McpServerConfig;
  connected: boolean;
  tools: McpToolSpec[];
  last_error?: string | null;
}

export type SettingsModalTab =
  | 'endpoint'
  | 'gguf'
  | 'hub'
  | 'roles_rag'
  | 'mcp'
  | 'themes';

export interface LlmConfig {
  backendMode: LlmBackendMode;
  preset: EndpointPreset;
  baseUrl: string;
  apiKey: string;
  selectedModel: string;
  temperature: number;
  maxTokens: number;
  gguf: GgufLaunchConfig;
  roles: ModelRoleRouting;
  demoModeFallback: boolean;
}
