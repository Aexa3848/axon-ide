import { create } from 'zustand';
import {
  cancelAgentTask,
  cancelLocalChat,
  fetchHardwareSnapshot,
  getGgufServerStatus,
  isTauriRuntime,
  listLocalModels,
  listWorkspaceFiles,
  ragGetStatus,
  ragIndexWorkspace,
  readWorkspaceFile,
  resolveAgentArtifact,
  runAgentTask,
  simulateAgentLoopStream,
  startGgufServer,
  stopGgufServer,
  streamLocalChat,
  writeWorkspaceFile,
} from '@/lib/tauriBridge';
import {
  applyCustomCssOverride,
  applyIdeTheme,
  BUILTIN_THEMES,
  type IdeThemeDefinition,
} from '@/lib/themeEngine';
import { ThinkStreamParser } from '@/lib/thinkParser';
import type {
  AgentInteractionMode,
  AgentMessage,
  AgentStreamEvent,
  ArtifactCard,
  EditorTab,
  EndpointPreset,
  FileEntry,
  GgufLaunchConfig,
  HardwareSnapshot,
  LlamaServerStatus,
  LlmConfig,
  ModelInfo,
  ModelRoleRouting,
  RagStatusSummary,
  SettingsModalTab,
  ViewMode,
} from '@/types/ide';

const DEMO_TABS: EditorTab[] = [
  {
    id: 'demo-agent-loop',
    name: 'agent_loop.ts',
    path: 'workspace/src/agent_loop.ts',
    language: 'typescript',
    isDirty: false,
    isVirtual: true,
    content: `// LocalGravity IDE — Sample Agent Loop Module
// Hotkeys: Ctrl+K (Inline AI) | Ctrl+L (Ask File) | Ctrl+Shift+A (Mission Control) | Ctrl+\` (Terminal)

export interface AgentStep {
  id: string;
  thought: string;
  toolCall?: { name: string; args: Record<string, unknown> };
  requiresApproval: boolean;
}

export async function executePlannedStep(step: AgentStep): Promise<string> {
  if (step.requiresApproval) {
    return \`[Artifact Gate] Waiting for user approval on step \${step.id}\`;
  }
  if (!step.toolCall) {
    return step.thought;
  }
  return \`Executed tool \${step.toolCall.name} locally.\`;
}
`,
  },
  {
    id: 'demo-llama-config',
    name: 'local_runtime.rs',
    path: 'workspace/src-tauri/local_runtime.rs',
    language: 'rust',
    isDirty: false,
    isVirtual: true,
    content: `// Managed llama.cpp GGUF launch configuration preview
pub struct RuntimeProfile {
    pub model_family: &'static str,
    pub ctx_size: u32,
    pub gpu_layers: i32,
    pub flash_attention: bool,
    pub kv_cache: &'static str,
}

pub fn default_qwen_coder_profile() -> RuntimeProfile {
    RuntimeProfile {
        model_family: "Qwen3-Coder / DeepSeek-R1",
        ctx_size: 32_768,
        gpu_layers: -1, // Offload all layers to GPU
        flash_attention: true,
        kv_cache: "q8_0",
    }
}
`,
  },
];

const DEMO_FILES: FileEntry[] = [
  {
    name: 'src',
    path: 'workspace/src',
    is_dir: true,
    children: [
      {
        name: 'agent_loop.ts',
        path: 'workspace/src/agent_loop.ts',
        is_dir: false,
      },
    ],
  },
  {
    name: 'src-tauri',
    path: 'workspace/src-tauri',
    is_dir: true,
    children: [
      {
        name: 'local_runtime.rs',
        path: 'workspace/src-tauri/local_runtime.rs',
        is_dir: false,
      },
    ],
  },
];

const INITIAL_ARTIFACT: ArtifactCard = {
  id: 'artifact-welcome-plan',
  kind: 'implementation_plan',
  title: 'Agent Loop & PTY Terminal Ready',
  summary: 'Connect Ollama / LM Studio / GGUF, open a project folder, and run autonomous edits.',
  files: ['src/agent_loop.ts', 'src-tauri/local_runtime.rs'],
  body: [
    '1. Open a real workspace folder in Explorer (left panel).',
    '2. Configure a local model in Top Bar -> Local LLM (Qwen Coder / DeepSeek-R1).',
    '3. In Agent mode, the model can call list_files, read_file, search_code, propose_file_edit (Diff Gate), and run_terminal_command.',
    '4. Press Ctrl+` to toggle the integrated native PTY terminal.',
  ].join('\n'),
  status: 'pending',
  isLiveGate: false,
  createdAt: Date.now(),
};

export const ENDPOINT_PRESETS: Record<EndpointPreset, { label: string; url: string }> = {
  ollama: { label: 'Ollama', url: 'http://127.0.0.1:11434/v1' },
  lmstudio: { label: 'LM Studio', url: 'http://127.0.0.1:1234/v1' },
  vllm: { label: 'vLLM', url: 'http://127.0.0.1:8000/v1' },
  custom: { label: 'Custom OpenAI-API', url: 'http://127.0.0.1:8080/v1' },
};

function detectLanguage(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'js':
    case 'jsx':
      return 'javascript';
    case 'rs':
      return 'rust';
    case 'py':
      return 'python';
    case 'json':
      return 'json';
    case 'css':
      return 'css';
    case 'html':
      return 'html';
    case 'md':
      return 'markdown';
    case 'toml':
      return 'ini';
    default:
      return 'plaintext';
  }
}

interface IdeStoreState {
  // Layout & Navigation
  viewMode: ViewMode;
  agentMode: AgentInteractionMode;
  isModelModalOpen: boolean;
  settingsModalTab: SettingsModalTab;
  isInlineEditOpen: boolean;
  isTerminalOpen: boolean;
  selectedEditorCode: string;
  chatInputFocusNonce: number;

  // Theme & Language
  language: 'ru' | 'en';
  themes: IdeThemeDefinition[];
  activeThemeId: string;
  customCss: string;

  // Workspace & Editor
  workspaceRoot: string | null;
  fileTree: FileEntry[];
  tabs: EditorTab[];
  activeTabId: string;

  // Local LLM & Hardware
  llmConfig: LlmConfig;
  availableModels: ModelInfo[];
  isLoadingModels: boolean;
  connectionStatus: 'idle' | 'connected' | 'error';
  connectionError: string | null;
  llamaServerStatus: LlamaServerStatus;
  hardware: HardwareSnapshot | null;
  liveTokensPerSec: number;

  // Local Code RAG state
  ragStatus: RagStatusSummary;
  isIndexingRag: boolean;
  ragProgress: {
    processedFiles: number;
    totalFiles: number;
    chunksIndexed: number;
    currentFile: string;
  } | null;

  // Agent Conversation & Artifacts
  messages: AgentMessage[];
  isGenerating: boolean;
  activeMissionGoal: string;

  // Actions
  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  setAgentMode: (mode: AgentInteractionMode) => void;
  setModelModalOpen: (open: boolean, tab?: SettingsModalTab) => void;
  setSettingsModalTab: (tab: SettingsModalTab) => void;
  setLanguage: (lang: 'ru' | 'en') => void;
  toggleLanguage: () => void;
  selectTheme: (themeId: string) => void;
  importTheme: (theme: IdeThemeDefinition) => void;
  setCustomCss: (css: string) => void;
  initThemes: () => void;
  setInlineEditOpen: (open: boolean) => void;
  setTerminalOpen: (open: boolean) => void;
  toggleTerminal: () => void;
  setSelectedEditorCode: (code: string) => void;
  triggerChatFocus: () => void;

  // Workspace actions
  openWorkspaceRoot: (rootPath: string) => Promise<void>;
  refreshWorkspaceTree: () => Promise<void>;
  openFile: (path: string, name: string) => Promise<void>;
  reloadFileFromDisk: (path: string) => Promise<void>;
  setActiveTab: (id: string) => void;
  closeTab: (id: string) => void;
  updateActiveTabContent: (content: string) => void;
  saveActiveTab: () => Promise<void>;

  // LLM actions
  updateLlmConfig: (patch: Partial<LlmConfig>) => void;
  selectChatModel: (modelId: string) => void;
  updateGgufConfig: (patch: Partial<GgufLaunchConfig>) => void;
  updateRoles: (patch: Partial<ModelRoleRouting>) => void;
  resolveModelForRole: (role: 'planner' | 'coder' | 'fim') => string;
  applyEndpointPreset: (preset: EndpointPreset) => void;
  refreshModels: () => Promise<void>;
  launchGgufServer: () => Promise<void>;
  shutdownGgufServer: () => Promise<void>;
  refreshHardware: () => Promise<void>;
  indexCurrentWorkspace: () => Promise<void>;
  refreshRagStatus: () => Promise<void>;

  // Chat / Agent actions
  sendAgentPrompt: (
    prompt: string,
    options?: { includeActiveFile?: boolean; inlineTarget?: string }
  ) => Promise<void>;
  stopGeneration: () => Promise<void>;
  decideArtifact: (
    messageId: string,
    artifactId: string,
    approved: boolean,
    feedback?: string
  ) => Promise<void>;
  clearMessages: () => void;
}

export const useIdeStore = create<IdeStoreState>((set, get) => ({
  viewMode: 'editor',
  agentMode: 'agent',
  isModelModalOpen: false,
  settingsModalTab: 'endpoint',
  isInlineEditOpen: false,
  isTerminalOpen: true,
  selectedEditorCode: '',
  chatInputFocusNonce: 0,

  language: 'ru',
  themes: BUILTIN_THEMES,
  activeThemeId: BUILTIN_THEMES[0].id,
  customCss: '',

  workspaceRoot: null,
  fileTree: DEMO_FILES,
  tabs: DEMO_TABS,
  activeTabId: DEMO_TABS[0].id,

  llmConfig: {
    backendMode: 'endpoint',
    preset: 'ollama',
    baseUrl: ENDPOINT_PRESETS.ollama.url,
    apiKey: '',
    selectedModel: 'qwen2.5-coder:7b',
    temperature: 0.2,
    maxTokens: 4096,
    demoModeFallback: true,
    gguf: {
      server_binary: 'llama-server',
      model_path: '',
      port: 8089,
      ctx_size: 32768,
      gpu_layers: -1,
      flash_attn: true,
      kv_cache_type: 'q8_0',
    },
    roles: {
      enabled: false,
      plannerModel: 'deepseek-r1:8b',
      coderModel: 'qwen2.5-coder:7b',
      fimModel: 'qwen2.5-coder:1.5b',
      fimEnabled: false,
      embeddingModel: 'nomic-embed-text',
    },
  },
  availableModels: [],
  isLoadingModels: false,
  connectionStatus: 'idle',
  connectionError: null,
  llamaServerStatus: { running: false, base_url: null, model_path: null, pid: null },
  hardware: null,
  liveTokensPerSec: 0,
  ragStatus: { indexed: false, mode: 'none', file_count: 0, chunk_count: 0 },
  isIndexingRag: false,
  ragProgress: null,

  messages: [
    {
      id: 'welcome-msg',
      role: 'assistant',
      thinking:
        'LocalGravity Step 2 loaded: ReAct Agent Loop, Tool Runtime (ripgrep search, Unified Diff Gate, captured shell runner), and native PTY terminal.',
      content:
        'Добро пожаловать в **LocalGravity IDE**. В режиме **Agent** локальная модель может искать по коду, читать файлы, предлагать **Unified Diff** перед записью на диск и выполнять команды сборки/тестов с перехватом ошибок.',
      isThinking: false,
      isStreaming: false,
      thinkingDurationMs: 380,
      artifacts: [INITIAL_ARTIFACT],
      createdAt: Date.now(),
    },
  ],
  isGenerating: false,
  activeMissionGoal: 'Автономный цикл агента с Diff Gate и встроенным PTY-терминалом',

  setViewMode: (viewMode) => set({ viewMode }),
  toggleViewMode: () =>
    set((s) => ({ viewMode: s.viewMode === 'editor' ? 'mission_control' : 'editor' })),
  setAgentMode: (agentMode) => set({ agentMode }),
  setModelModalOpen: (isModelModalOpen, tab) =>
    set((s) => ({
      isModelModalOpen,
      settingsModalTab: tab ?? s.settingsModalTab,
    })),
  setSettingsModalTab: (settingsModalTab) => set({ settingsModalTab }),
  setLanguage: (language) => {
    try {
      localStorage.setItem('lg_language', language);
    } catch {
      // Ignore
    }
    set({ language });
  },
  toggleLanguage: () => {
    const next = get().language === 'ru' ? 'en' : 'ru';
    get().setLanguage(next);
  },
  selectTheme: (themeId) => {
    const found = get().themes.find((t) => t.id === themeId);
    if (!found) return;
    applyIdeTheme(found);
    try {
      localStorage.setItem('lg_active_theme', themeId);
    } catch {
      // Ignore storage errors
    }
    set({ activeThemeId: themeId });
  },
  importTheme: (theme) => {
    const nextThemes = [...get().themes, theme];
    applyIdeTheme(theme);
    try {
      const customOnly = nextThemes.filter((t) => t.source === 'vscode-json');
      localStorage.setItem('lg_custom_themes', JSON.stringify(customOnly));
      localStorage.setItem('lg_active_theme', theme.id);
    } catch {
      // Ignore
    }
    set({ themes: nextThemes, activeThemeId: theme.id });
  },
  setCustomCss: (customCss) => {
    applyCustomCssOverride(customCss);
    try {
      localStorage.setItem('lg_custom_css', customCss);
    } catch {
      // Ignore
    }
    set({ customCss });
  },
  initThemes: () => {
    try {
      const savedLang = localStorage.getItem('lg_language');
      const language: 'ru' | 'en' = savedLang === 'en' ? 'en' : 'ru';
      const savedCustom = JSON.parse(
        localStorage.getItem('lg_custom_themes') || '[]'
      ) as IdeThemeDefinition[];
      const merged = [...BUILTIN_THEMES, ...savedCustom];
      const savedId = localStorage.getItem('lg_active_theme') || BUILTIN_THEMES[0].id;
      const active = merged.find((t) => t.id === savedId) || BUILTIN_THEMES[0];
      const savedCss = localStorage.getItem('lg_custom_css') || '';
      applyIdeTheme(active);
      if (savedCss) applyCustomCssOverride(savedCss);
      set({ language, themes: merged, activeThemeId: active.id, customCss: savedCss });
    } catch {
      applyIdeTheme(BUILTIN_THEMES[0]);
    }
  },
  setInlineEditOpen: (isInlineEditOpen) => set({ isInlineEditOpen }),
  setTerminalOpen: (isTerminalOpen) => set({ isTerminalOpen }),
  toggleTerminal: () => set((s) => ({ isTerminalOpen: !s.isTerminalOpen })),
  setSelectedEditorCode: (selectedEditorCode) => set({ selectedEditorCode }),
  triggerChatFocus: () => set((s) => ({ chatInputFocusNonce: s.chatInputFocusNonce + 1 })),

  openWorkspaceRoot: async (rootPath) => {
    const entries = await listWorkspaceFiles(rootPath);
    set({ workspaceRoot: rootPath, fileTree: entries });
  },

  refreshWorkspaceTree: async () => {
    const root = get().workspaceRoot;
    if (!root) return;
    const entries = await listWorkspaceFiles(root);
    set({ fileTree: entries });
  },

  openFile: async (path, name) => {
    const existing = get().tabs.find((t) => t.path === path);
    if (existing) {
      set({ activeTabId: existing.id });
      return;
    }

    const content = await readWorkspaceFile(path);
    const tab: EditorTab = {
      id: path,
      name,
      path,
      language: detectLanguage(name),
      content,
      isDirty: false,
      isVirtual: false,
    };
    set((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }));
  },

  reloadFileFromDisk: async (path) => {
    try {
      const content = await readWorkspaceFile(path);
      const norm = path.replace(/\\/g, '/').toLowerCase();
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.path.replace(/\\/g, '/').toLowerCase() === norm
            ? { ...t, content, isDirty: false }
            : t
        ),
      }));
    } catch {
      // Ignore if file wasn't open or readable
    }
  },

  setActiveTab: (activeTabId) => set({ activeTabId }),

  closeTab: (id) =>
    set((s) => {
      const next = s.tabs.filter((t) => t.id !== id);
      const activeTabId =
        s.activeTabId === id ? next[next.length - 1]?.id ?? '' : s.activeTabId;
      return { tabs: next, activeTabId };
    }),

  updateActiveTabContent: (content) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === s.activeTabId ? { ...t, content, isDirty: true } : t
      ),
    })),

  saveActiveTab: async () => {
    const { tabs, activeTabId } = get();
    const active = tabs.find((t) => t.id === activeTabId);
    if (!active || active.isVirtual) return;
    await writeWorkspaceFile(active.path, active.content);
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === activeTabId ? { ...t, isDirty: false } : t)),
    }));
  },

  updateLlmConfig: (patch) =>
    set((s) => ({ llmConfig: { ...s.llmConfig, ...patch } })),

  selectChatModel: (modelId) =>
    set((s) => {
      const nextRoles = { ...s.llmConfig.roles };
      if (s.agentMode === 'ask') {
        nextRoles.coderModel = modelId;
      } else {
        nextRoles.plannerModel = modelId;
      }
      return {
        llmConfig: {
          ...s.llmConfig,
          selectedModel: modelId,
          roles: nextRoles,
        },
      };
    }),

  updateGgufConfig: (patch) =>
    set((s) => ({
      llmConfig: { ...s.llmConfig, gguf: { ...s.llmConfig.gguf, ...patch } },
    })),

  updateRoles: (patch) =>
    set((s) => ({
      llmConfig: { ...s.llmConfig, roles: { ...s.llmConfig.roles, ...patch } },
    })),

  resolveModelForRole: (role) => {
    const { llmConfig } = get();
    if (!llmConfig.roles.enabled) {
      return role === 'fim'
        ? llmConfig.roles.fimModel || llmConfig.selectedModel
        : llmConfig.selectedModel;
    }
    if (role === 'planner') return llmConfig.roles.plannerModel || llmConfig.selectedModel;
    if (role === 'coder') return llmConfig.roles.coderModel || llmConfig.selectedModel;
    return llmConfig.roles.fimModel || llmConfig.selectedModel;
  },

  applyEndpointPreset: (preset) =>
    set((s) => ({
      llmConfig: {
        ...s.llmConfig,
        backendMode: 'endpoint',
        preset,
        baseUrl: ENDPOINT_PRESETS[preset].url,
      },
    })),

  refreshModels: async () => {
    const { llmConfig, llamaServerStatus } = get();
    const targetUrl =
      llmConfig.backendMode === 'gguf_local' && llamaServerStatus.base_url
        ? llamaServerStatus.base_url
        : llmConfig.baseUrl;

    set({ isLoadingModels: true, connectionError: null });
    try {
      const models = await listLocalModels(targetUrl, llmConfig.apiKey);
      set((s) => ({
        availableModels: models,
        isLoadingModels: false,
        connectionStatus: 'connected',
        connectionError: null,
        llmConfig: {
          ...s.llmConfig,
          selectedModel:
            models.length > 0 && !models.some((m) => m.id === s.llmConfig.selectedModel)
              ? models[0].id
              : s.llmConfig.selectedModel,
        },
      }));
    } catch (err) {
      set({
        isLoadingModels: false,
        connectionStatus: 'error',
        connectionError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  launchGgufServer: async () => {
    const { llmConfig } = get();
    set({ isLoadingModels: true, connectionError: null });
    try {
      const status = await startGgufServer(llmConfig.gguf);
      set((s) => ({
        llamaServerStatus: status,
        connectionStatus: status.running ? 'connected' : 'idle',
        isLoadingModels: false,
        llmConfig: {
          ...s.llmConfig,
          backendMode: 'gguf_local',
          baseUrl: status.base_url ?? s.llmConfig.baseUrl,
        },
      }));
      await get().refreshModels();
    } catch (err) {
      set({
        isLoadingModels: false,
        connectionStatus: 'error',
        connectionError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  shutdownGgufServer: async () => {
    const status = await stopGgufServer();
    set({ llamaServerStatus: status, connectionStatus: 'idle' });
  },

  refreshHardware: async () => {
    try {
      const [hw, ggufStatus] = await Promise.all([
        fetchHardwareSnapshot(),
        getGgufServerStatus(),
      ]);
      set({ hardware: hw, llamaServerStatus: ggufStatus });
    } catch {
      // Ignore polling errors
    }
  },

  refreshRagStatus: async () => {
    try {
      const summary = await ragGetStatus();
      set({ ragStatus: summary });
    } catch {
      // Ignore
    }
  },

  indexCurrentWorkspace: async () => {
    const { workspaceRoot, llmConfig, llamaServerStatus } = get();
    const root = workspaceRoot || '.';
    const baseUrl =
      llmConfig.backendMode === 'gguf_local' && llamaServerStatus.base_url
        ? llamaServerStatus.base_url
        : llmConfig.baseUrl;

    set({ isIndexingRag: true, ragProgress: null, connectionError: null });
    try {
      const summary = await ragIndexWorkspace(
        root,
        baseUrl,
        llmConfig.apiKey || null,
        llmConfig.roles.embeddingModel,
        (ev) => {
          if (ev.type === 'progress') {
            set({
              ragProgress: {
                processedFiles: ev.processed_files,
                totalFiles: ev.total_files,
                chunksIndexed: ev.chunks_indexed,
                currentFile: ev.current_file,
              },
            });
          } else if (ev.type === 'completed') {
            set({ ragStatus: ev.summary, isIndexingRag: false });
          } else if (ev.type === 'error') {
            set({ isIndexingRag: false, connectionError: ev.message });
          }
        }
      );
      set({ ragStatus: summary, isIndexingRag: false });
    } catch (err) {
      set({
        isIndexingRag: false,
        connectionError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  sendAgentPrompt: async (prompt, options) => {
    const trimmed = prompt.trim();
    if (!trimmed || get().isGenerating) return;

    const state = get();
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;

    const userMessage: AgentMessage = {
      id: userMsgId,
      role: 'user',
      content: trimmed,
      thinking: '',
      isThinking: false,
      isStreaming: false,
      attachedFile: options?.includeActiveFile ? activeTab?.name : undefined,
      createdAt: Date.now(),
    };

    const assistantMessage: AgentMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      thinking: '',
      isThinking: false,
      isStreaming: true,
      toolTraces: [],
      artifacts: [],
      createdAt: Date.now(),
    };

    set((s) => ({
      isGenerating: true,
      activeMissionGoal: s.agentMode === 'agent' ? trimmed : s.activeMissionGoal,
      messages: [...s.messages, userMessage, assistantMessage],
    }));

    const parser = new ThinkStreamParser();
    const activeBaseUrl =
      state.llmConfig.backendMode === 'gguf_local' && state.llamaServerStatus.base_url
        ? state.llamaServerStatus.base_url
        : state.llmConfig.baseUrl;

    const handleAgentStreamEvent = (event: AgentStreamEvent) => {
      if (event.type === 'step_started') {
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, stepInfo: { current: event.step, max: event.max_steps } }
              : m
          ),
        }));
      } else if (event.type === 'reasoning_delta') {
        const delta = parser.pushDedicatedReasoning(event.text);
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  thinking: m.thinking + delta.thinkingDelta,
                  isThinking: delta.isThinking,
                  thinkingDurationMs: Math.round(delta.thinkingDurationMs),
                }
              : m
          ),
        }));
      } else if (event.type === 'content_delta') {
        const delta = parser.pushContent(event.text);
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  thinking: m.thinking + delta.thinkingDelta,
                  content: m.content + delta.contentDelta,
                  isThinking: delta.isThinking,
                  thinkingDurationMs: Math.round(delta.thinkingDurationMs),
                }
              : m
          ),
        }));
      } else if (event.type === 'metrics') {
        set((s) => ({
          liveTokensPerSec: event.tokens_per_sec,
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, tokensPerSec: event.tokens_per_sec, totalTokens: event.tokens }
              : m
          ),
        }));
      } else if (event.type === 'tool_started') {
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  toolTraces: [
                    ...(m.toolTraces ?? []),
                    {
                      callId: event.call_id,
                      name: event.name,
                      argumentsPreview: event.arguments_preview,
                      status: 'running',
                    },
                  ],
                }
              : m
          ),
        }));
      } else if (event.type === 'tool_finished') {
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  toolTraces: (m.toolTraces ?? []).map((tr) =>
                    tr.callId === event.call_id
                      ? {
                          ...tr,
                          status: event.ok ? 'success' : 'error',
                          outputPreview: event.output_preview,
                          durationMs: event.duration_ms,
                        }
                      : tr
                  ),
                }
              : m
          ),
        }));
      } else if (event.type === 'artifact_pending') {
        const isTerminalLog = event.kind === 'terminal_log';
        const card: ArtifactCard = {
          id: event.artifact_id,
          kind: event.kind,
          title: event.title,
          summary: event.summary,
          files: event.files,
          body: event.body,
          status: isTerminalLog ? 'info' : 'pending',
          isLiveGate: !isTerminalLog && isTauriRuntime(),
          createdAt: Date.now(),
        };
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, artifacts: [...(m.artifacts ?? []), card] }
              : m
          ),
        }));
      } else if (event.type === 'artifact_resolved') {
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  artifacts: (m.artifacts ?? []).map((a) =>
                    a.id === event.artifact_id ? { ...a, status: event.status } : a
                  ),
                }
              : m
          ),
        }));
      } else if (event.type === 'file_modified') {
        void get().reloadFileFromDisk(event.path);
        void get().refreshWorkspaceTree();
      } else if (event.type === 'done') {
        const tail = parser.finalize();
        set((s) => ({
          isGenerating: false,
          connectionStatus: 'connected',
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  thinking: m.thinking + tail.thinkingDelta,
                  content: m.content + tail.contentDelta,
                  isThinking: false,
                  isStreaming: false,
                  thinkingDurationMs: Math.round(tail.thinkingDurationMs),
                }
              : m
          ),
        }));
      } else if (event.type === 'error') {
        set((s) => ({
          isGenerating: false,
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, isStreaming: false, isThinking: false, error: event.message }
              : m
          ),
        }));
      }
    };

    // Route autonomous Agent mode through the Rust ReAct Agent Loop (with real tools & Diff Gate)
    if (state.agentMode === 'agent' && !options?.inlineTarget) {
      const plannerModel = get().resolveModelForRole('planner');
      try {
        await runAgentTask(
          {
            base_url: activeBaseUrl,
            api_key: state.llmConfig.apiKey || null,
            model: plannerModel,
            workspace_root: state.workspaceRoot,
            active_file_path: options?.includeActiveFile ? activeTab?.path ?? null : null,
            active_file_content: options?.includeActiveFile ? activeTab?.content ?? null : null,
            goal: trimmed,
            temperature: state.llmConfig.temperature,
            max_steps: 8,
          },
          handleAgentStreamEvent
        );
        return;
      } catch (err) {
        if (state.llmConfig.demoModeFallback) {
          set((s) => ({
            messages: s.messages.map((m) =>
              m.id === assistantMsgId
                ? { ...m, error: undefined, content: '', thinking: '', toolTraces: [], artifacts: [] }
                : m
            ),
          }));
          await simulateAgentLoopStream(
            trimmed,
            activeTab?.path ?? 'workspace/src/agent_loop.ts',
            handleAgentStreamEvent
          );
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        set((s) => ({
          isGenerating: false,
          connectionStatus: 'error',
          connectionError: message,
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, isStreaming: false, isThinking: false, error: message }
              : m
          ),
        }));
        return;
      }
    }

    // Standard Ask / Plan / Ctrl+K inline chat stream
    const systemPrompt =
      state.agentMode === 'plan'
        ? 'You are LocalGravity Architect. Reason inside <think>...</think> and produce a structured Implementation Plan with affected files.'
        : 'You are LocalGravity Assistant running locally. Reason inside <think>...</think> when helpful and answer concisely.';

    let contextualPrompt = trimmed;
    if (options?.inlineTarget) {
      contextualPrompt = `Inline edit request for ${activeTab?.name ?? 'current file'}:\nInstruction: ${trimmed}\n\nSelected code:\n\`\`\`${activeTab?.language ?? ''}\n${options.inlineTarget}\n\`\`\``;
    } else if (options?.includeActiveFile && activeTab) {
      contextualPrompt = `Context file: ${activeTab.path}\n\`\`\`${activeTab.language}\n${activeTab.content}\n\`\`\`\n\nRequest: ${trimmed}`;
    }

    const historyMessages = state.messages
      .filter((m) => m.id !== 'welcome-msg' && !m.error)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    const routedModel =
      state.agentMode === 'plan'
        ? get().resolveModelForRole('planner')
        : get().resolveModelForRole('coder');

    try {
      await streamLocalChat(
        {
          base_url: activeBaseUrl,
          api_key: state.llmConfig.apiKey || null,
          model: routedModel,
          temperature: state.llmConfig.temperature,
          max_tokens: state.llmConfig.maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            ...historyMessages,
            { role: 'user', content: contextualPrompt },
          ],
        },
        (event) => {
          if (event.type === 'reasoning_delta') {
            handleAgentStreamEvent(event);
          } else if (event.type === 'content_delta') {
            handleAgentStreamEvent(event);
          } else if (event.type === 'metrics') {
            handleAgentStreamEvent(event);
          } else if (event.type === 'done') {
            const tail = parser.finalize();
            set((s) => ({
              isGenerating: false,
              liveTokensPerSec: event.tokens_per_sec,
              connectionStatus: 'connected',
              messages: s.messages.map((m) => {
                if (m.id !== assistantMsgId) return m;
                const finalContent = m.content + tail.contentDelta;
                const extraArtifacts: ArtifactCard[] =
                  s.agentMode === 'plan' && finalContent.trim().length > 40
                    ? [
                        {
                          id: `plan-${Date.now()}`,
                          kind: 'implementation_plan',
                          title: `Action Plan — ${trimmed.slice(0, 44)}`,
                          summary: 'Generated local implementation plan.',
                          files: activeTab ? [activeTab.path] : [],
                          body: finalContent.slice(0, 800),
                          status: 'pending',
                          isLiveGate: false,
                          createdAt: Date.now(),
                        },
                      ]
                    : [];
                return {
                  ...m,
                  thinking: m.thinking + tail.thinkingDelta,
                  content: finalContent,
                  isThinking: false,
                  isStreaming: false,
                  thinkingDurationMs: Math.round(tail.thinkingDurationMs),
                  tokensPerSec: event.tokens_per_sec,
                  totalTokens: event.total_tokens,
                  artifacts: [...(m.artifacts ?? []), ...extraArtifacts],
                };
              }),
            }));
          } else if (event.type === 'error') {
            handleAgentStreamEvent(event);
          }
        }
      );
    } catch (err) {
      if (state.llmConfig.demoModeFallback) {
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === assistantMsgId ? { ...m, error: undefined, content: '', thinking: '' } : m
          ),
        }));
        await simulateAgentLoopStream(
          trimmed,
          activeTab?.path ?? 'workspace/src/agent_loop.ts',
          handleAgentStreamEvent
        );
      } else {
        const message = err instanceof Error ? err.message : String(err);
        set((s) => ({
          isGenerating: false,
          connectionStatus: 'error',
          connectionError: message,
          messages: s.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, isStreaming: false, isThinking: false, error: message }
              : m
          ),
        }));
      }
    }
  },

  stopGeneration: async () => {
    await Promise.all([cancelLocalChat(), cancelAgentTask()]);
    set((s) => ({
      isGenerating: false,
      messages: s.messages.map((m) =>
        m.isStreaming ? { ...m, isStreaming: false, isThinking: false } : m
      ),
    }));
  },

  decideArtifact: async (messageId, artifactId, approved, feedback) => {
    const targetMsg = get().messages.find((m) => m.id === messageId);
    const targetArtifact = targetMsg?.artifacts?.find((a) => a.id === artifactId);

    // Update UI immediately for snappy feedback
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              artifacts: (m.artifacts ?? []).map((a) =>
                a.id === artifactId
                  ? { ...a, status: approved ? 'approved' : 'rejected' }
                  : a
              ),
            }
          : m
      ),
    }));

    // Unblock Rust oneshot approval gate if this artifact came from a live Agent Loop
    if (targetArtifact?.isLiveGate) {
      try {
        await resolveAgentArtifact(artifactId, approved, feedback);
      } catch (err) {
        set({
          connectionError: err instanceof Error ? err.message : String(err),
        });
      }
    }
  },

  clearMessages: () => set({ messages: [] }),
}));
