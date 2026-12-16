import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Cpu,
  Download,
  FileCode2,
  Loader2,
  Paperclip,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  User,
} from 'lucide-react';
import { ArtifactPreviewCard } from '@/components/agent/ArtifactPreviewCard';
import { ThinkBlock } from '@/components/agent/ThinkBlock';
import { ToolTraceList } from '@/components/agent/ToolTraceList';
import { useT } from '@/lib/i18n';
import { ollamaPullModel } from '@/lib/tauriBridge';
import { useIdeStore } from '@/store/useIdeStore';
import type { AgentInteractionMode } from '@/types/ide';

const MODES: Array<{ id: AgentInteractionMode; label: string }> = [
  { id: 'ask', label: 'Ask' },
  { id: 'plan', label: 'Plan' },
  { id: 'agent', label: 'Agent' },
];

const UNCENSORED_DEEPSEEK_MODELS: Array<{ id: string; label: string }> = [
  {
    id: 'huihui_ai/deepseek-r1-abliterated:8b-0528-qwen3',
    label: 'DeepSeek-R1 0528 Qwen3 8B (Abliterated)',
  },
  {
    id: 'huihui_ai/deepseek-r1-abliterated:8b',
    label: 'DeepSeek-R1 8B (Abliterated)',
  },
  {
    id: 'huihui_ai/deepseek-r1-abliterated:14b',
    label: 'DeepSeek-R1 14B (Abliterated)',
  },
];

const UNCENSORED_QWEN_MODELS: Array<{ id: string; label: string }> = [
  {
    id: 'huihui_ai/Qwen4-abliterated',
    label: 'Qwen 4 (35B-A3B MoE · Abliterated)',
  },
  {
    id: 'robit/qwen4-35b-a3b-obliterated',
    label: 'Qwen 4 35B-A3B OBLITERATUS (Tool+Think)',
  },
  {
    id: 'orcarouter/Qwen4-35B-A3B-abliterated',
    label: 'Qwen 4 35B-A3B (OrcaRouter Abliterated)',
  },
  {
    id: 'huihui_ai/qwen3.5-abliterated',
    label: 'Qwen 3.5 (Abliterated)',
  },
  {
    id: 'huihui_ai/Qwen3.8-abliterated',
    label: 'Qwen 3.8 (Abliterated)',
  },
  {
    id: 'huihui_ai/qwen3-coder-abliterated',
    label: 'Qwen 3 Coder (Abliterated)',
  },
  {
    id: 'huihui_ai/qwen3-abliterated:8b',
    label: 'Qwen 3 8B (Abliterated)',
  },
  {
    id: 'huihui_ai/qwen2.5-coder-abliterate:7b',
    label: 'Qwen 2.5 Coder 7B (Abliterated)',
  },
  {
    id: 'dolphin-llama3:8b',
    label: 'Dolphin Llama 3 8B (Uncensored)',
  },
];

const STANDARD_LOCAL_MODELS: Array<{ id: string; label: string }> = [
  { id: 'qwen4:35b-a3b', label: 'Qwen 4 35B-A3B MoE (Standard)' },
  { id: 'qwen3:8b', label: 'Qwen 3 8B (Standard)' },
  { id: 'qwen2.5-coder:7b', label: 'Qwen 2.5 Coder 7B (Standard)' },
  { id: 'deepseek-r1:8b', label: 'DeepSeek-R1 8B (Standard)' },
];

export const AgentSidebar: React.FC<{ fullWidth?: boolean }> = ({ fullWidth = false }) => {
  const {
    agentMode,
    setAgentMode,
    messages,
    isGenerating,
    tabs,
    activeTabId,
    chatInputFocusNonce,
    llmConfig,
    availableModels,
    isLoadingModels,
    connectionStatus,
    resolveModelForRole,
    selectChatModel,
    refreshModels,
    setModelModalOpen,
    sendAgentPrompt,
    stopGeneration,
    decideArtifact,
    clearMessages,
  } = useIdeStore();

  const { t } = useT();
  const [pullState, setPullState] = useState<{
    model: string;
    status: string;
    percent: number;
    error?: string;
  } | null>(null);

  const currentModel =
    agentMode === 'ask'
      ? resolveModelForRole('coder')
      : resolveModelForRole('planner');

  const installedIds = availableModels.map((m) => m.id);
  const isCurrentInstalled = installedIds.includes(currentModel);
  const allPresetIds = [
    ...UNCENSORED_DEEPSEEK_MODELS,
    ...UNCENSORED_QWEN_MODELS,
    ...STANDARD_LOCAL_MODELS,
  ].map((m) => m.id);
  const includeCurrentCustom =
    currentModel &&
    !installedIds.includes(currentModel) &&
    !allPresetIds.includes(currentModel);

  const handlePullSelectedModel = async () => {
    if (!currentModel || pullState) return;
    setPullState({ model: currentModel, status: t.connectingOllama, percent: 0 });
    try {
      await ollamaPullModel(llmConfig.baseUrl, currentModel, (ev) => {
        if (ev.type === 'progress') {
          setPullState({
            model: ev.model,
            status: ev.status,
            percent: ev.percent,
          });
        } else if (ev.type === 'completed') {
          setPullState(null);
          void refreshModels();
        } else if (ev.type === 'error') {
          setPullState({
            model: ev.model,
            status: t.pullError,
            percent: 0,
            error: ev.message,
          });
        }
      });
      await refreshModels();
      setPullState(null);
    } catch (err) {
      setPullState({
        model: currentModel,
        status: t.pullError,
        percent: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const [input, setInput] = useState('');
  const [includeActiveFile, setIncludeActiveFile] = useState(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listEndRef = useRef<HTMLDivElement>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId);

  useEffect(() => {
    if (chatInputFocusNonce > 0) {
      setIncludeActiveFile(true);
      inputRef.current?.focus();
    }
  }, [chatInputFocusNonce]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isGenerating]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || isGenerating) return;
    const text = input;
    setInput('');
    await sendAgentPrompt(text, { includeActiveFile });
  };

  return (
    <aside
      className={`${
        fullWidth ? 'flex-1 min-w-0' : 'w-[430px] shrink-0 border-l border-border-subtle'
      } bg-surface-panel flex flex-col h-full`}
    >
      {/* Header */}
      <div className="h-9 px-3 border-b border-border-subtle flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Bot className="w-4 h-4 text-accent-primary" />
          <span className="text-xs font-semibold text-ink-primary">{t.localAgent}</span>
        </div>

        <div className="flex items-center gap-1">
          <div className="flex items-center bg-surface-base p-0.5 rounded-md border border-border-subtle">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setAgentMode(m.id)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  agentMode === m.id
                    ? 'bg-accent-primary/25 text-indigo-200'
                    : 'text-ink-muted hover:text-ink-primary'
                }`}
              >
                {m.id === 'ask' ? t.modeAsk : m.id === 'plan' ? t.modePlan : t.modeAgent}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={clearMessages}
            className="p-1 rounded text-ink-muted hover:text-ink-primary hover:bg-surface-hover"
            title={t.clearChat}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {messages.map((msg) => (
          <div key={msg.id} className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-ink-muted">
              <span className="flex items-center gap-1.5 font-medium">
                {msg.role === 'user' ? (
                  <>
                    <User className="w-3.5 h-3.5 text-sky-400" />
                    <span className="text-ink-secondary">{t.you}</span>
                  </>
                ) : (
                  <>
                    <Bot className="w-3.5 h-3.5 text-accent-primary" />
                    <span className="text-indigo-300">LocalGravity</span>
                  </>
                )}
                {msg.stepInfo && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-mono text-indigo-300">
                    {t.stepLabel} {msg.stepInfo.current}/{msg.stepInfo.max}
                  </span>
                )}
                {msg.attachedFile && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-elevated border border-border-subtle text-[10px] font-mono text-sky-300">
                    <FileCode2 className="w-3 h-3" />
                    {msg.attachedFile}
                  </span>
                )}
              </span>

              {msg.tokensPerSec !== undefined && msg.tokensPerSec > 0 && (
                <span className="font-mono text-[10px] text-ink-muted">
                  {msg.tokensPerSec.toFixed(1)} tok/s
                </span>
              )}
            </div>

            {/* Collapsible <think> reasoning block */}
            {(msg.thinking || msg.isThinking) && (
              <ThinkBlock
                thinking={msg.thinking}
                isThinking={msg.isThinking}
                durationMs={msg.thinkingDurationMs}
              />
            )}

            {/* Tool execution traces */}
            {msg.toolTraces && msg.toolTraces.length > 0 && (
              <ToolTraceList traces={msg.toolTraces} />
            )}

            {/* Answer body */}
            {msg.content && (
              <div
                className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap select-text ${
                  msg.role === 'user'
                    ? 'bg-surface-elevated border border-border-subtle text-ink-primary'
                    : 'bg-surface-base/70 border border-border-subtle/70 text-ink-primary'
                }`}
              >
                {msg.content}
                {msg.isStreaming && !msg.isThinking && (
                  <span className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-accent-primary animate-pulse" />
                )}
              </div>
            )}

            {msg.error && (
              <div className="rounded-lg px-3 py-2 bg-red-950/30 border border-red-500/35 text-xs text-red-300 select-text">
                {msg.error}
              </div>
            )}

            {/* Artifact approval cards (Unified Diff, Command Approval, Terminal Output) */}
            {msg.artifacts && msg.artifacts.length > 0 && (
              <div className="space-y-2">
                {msg.artifacts.map((artifact) => (
                  <ArtifactPreviewCard
                    key={artifact.id}
                    artifact={artifact}
                    onDecision={(approved, feedback) =>
                      void decideArtifact(msg.id, artifact.id, approved, feedback)
                    }
                  />
                ))}
              </div>
            )}
          </div>
        ))}
        <div ref={listEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-border-subtle bg-surface-panel space-y-2"
      >
        {/* Inline Model Picker + Active File Context Row */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <div className="relative flex items-center min-w-0 flex-1 max-w-[240px] bg-surface-base border border-border-subtle hover:border-border-strong rounded-md px-1.5 py-0.5">
              <span
                className={`w-1.5 h-1.5 rounded-full mr-1.5 shrink-0 ${
                  connectionStatus === 'connected'
                    ? 'bg-emerald-400'
                    : connectionStatus === 'error'
                    ? 'bg-red-400'
                    : 'bg-amber-400'
                }`}
              />
              <Cpu className="w-3 h-3 text-accent-primary mr-1 shrink-0" />
              <select
                aria-label="Select local model for chat"
                value={currentModel}
                onChange={(e) => {
                  if (e.target.value === '__open_settings__') {
                    setModelModalOpen(true, 'endpoint');
                    return;
                  }
                  selectChatModel(e.target.value);
                }}
                className="w-full min-w-0 bg-surface-base text-[11px] font-mono text-ink-primary outline-none cursor-pointer truncate"
              >
                {installedIds.length > 0 && (
                  <optgroup label={t.groupInstalled}>
                    {installedIds.map((id) => (
                      <option key={id} value={id} className="bg-surface-panel text-ink-primary">
                        {id}
                      </option>
                    ))}
                  </optgroup>
                )}
                {includeCurrentCustom && (
                  <optgroup label={t.groupCurrent}>
                    <option value={currentModel} className="bg-surface-panel text-ink-primary">
                      {currentModel}
                    </option>
                  </optgroup>
                )}
                <optgroup label={t.groupDeepSeekUncensored}>
                  {UNCENSORED_DEEPSEEK_MODELS.filter((m) => !installedIds.includes(m.id)).map(
                    (m) => (
                      <option key={m.id} value={m.id} className="bg-surface-panel text-ink-primary">
                        {m.label}
                      </option>
                    )
                  )}
                </optgroup>
                <optgroup label={t.groupQwenUncensored}>
                  {UNCENSORED_QWEN_MODELS.filter((m) => !installedIds.includes(m.id)).map((m) => (
                    <option key={m.id} value={m.id} className="bg-surface-panel text-ink-primary">
                      {m.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t.groupStandard}>
                  {STANDARD_LOCAL_MODELS.filter((m) => !installedIds.includes(m.id)).map((m) => (
                    <option key={m.id} value={m.id} className="bg-surface-panel text-ink-primary">
                      {m.label}
                    </option>
                  ))}
                </optgroup>
                <option value="__open_settings__" className="bg-surface-panel text-indigo-300">
                  {t.openSettingsOption}
                </option>
              </select>
            </div>

            {!isCurrentInstalled && llmConfig.backendMode === 'endpoint' && (
              <button
                type="button"
                onClick={() => void handlePullSelectedModel()}
                disabled={Boolean(pullState && !pullState.error)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-accent-primary/20 hover:bg-accent-primary/35 border border-accent-primary/45 text-[11px] font-medium text-indigo-200 shrink-0 transition-colors"
                title={`${t.pullBtn} ${currentModel}`}
              >
                {pullState && !pullState.error ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                {t.pullBtn}
              </button>
            )}

            <button
              type="button"
              onClick={() => void refreshModels()}
              disabled={isLoadingModels}
              className="p-1 rounded-md bg-surface-base hover:bg-surface-hover border border-border-subtle text-ink-muted hover:text-ink-primary shrink-0"
              title={t.refreshModels}
            >
              <RefreshCw className={`w-3 h-3 ${isLoadingModels ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setModelModalOpen(true, 'hub')}
              className="p-1 rounded-md bg-surface-base hover:bg-surface-hover border border-border-subtle text-ink-muted hover:text-ink-primary shrink-0"
              title={t.openHubTooltip}
            >
              <SlidersHorizontal className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIncludeActiveFile((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono border transition-colors shrink-0 max-w-[130px] ${
              includeActiveFile && activeTab
                ? 'bg-sky-500/15 border-sky-500/35 text-sky-300'
                : 'bg-surface-base border-border-subtle text-ink-muted hover:text-ink-secondary'
            }`}
            title={t.attachFileTooltip}
          >
            <Paperclip className="w-3 h-3 shrink-0" />
            <span className="truncate">{activeTab ? activeTab.name : t.noFileChip}</span>
          </button>
        </div>

        {/* Inline Ollama Model Pull Progress Bar */}
        {pullState && (
          <div className="rounded-lg px-2.5 py-1.5 bg-surface-base border border-border-subtle space-y-1">
            <div className="flex items-center justify-between text-[10px] font-mono">
              <span className="truncate text-indigo-300">
                {pullState.model} · {pullState.status}
              </span>
              {pullState.percent > 0 && (
                <span className="text-ink-secondary ml-2 shrink-0">
                  {pullState.percent.toFixed(1)}%
                </span>
              )}
            </div>
            {pullState.error ? (
              <div className="flex items-center justify-between gap-2 text-[10px] text-red-300 font-mono">
                <span className="truncate">{pullState.error}</span>
                <button
                  type="button"
                  onClick={() => setPullState(null)}
                  className="text-ink-muted hover:text-ink-primary shrink-0"
                >
                  ✕
                </button>
              </div>
            ) : (
              <div className="h-1 rounded-full bg-surface-panel overflow-hidden">
                <div
                  className="h-full bg-accent-primary transition-all"
                  style={{ width: `${Math.min(100, Math.max(4, pullState.percent))}%` }}
                />
              </div>
            )}
          </div>
        )}

        <div className="relative flex items-end gap-2 bg-surface-base border border-border-strong focus-within:border-accent-primary rounded-xl p-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={
              agentMode === 'agent' ? t.placeholderAgent : t.placeholderAsk
            }
            className="flex-1 bg-transparent text-xs text-ink-primary placeholder:text-ink-muted resize-none outline-none leading-relaxed"
          />

          {isGenerating ? (
            <button
              type="button"
              onClick={() => void stopGeneration()}
              className="p-2 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-300 transition-colors"
              title={t.stopGen}
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="p-2 rounded-lg bg-accent-primary hover:bg-indigo-500 disabled:opacity-40 text-white transition-colors"
              title={t.sendMsg}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
};
