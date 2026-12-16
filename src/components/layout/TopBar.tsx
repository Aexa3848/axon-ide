import React from 'react';
import {
  Activity,
  Code2,
  Cpu,
  Database,
  HardDrive,
  Languages,
  Orbit,
  Palette,
  Plug,
  Radio,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useIdeStore } from '@/store/useIdeStore';

export const TopBar: React.FC = () => {
  const {
    viewMode,
    setViewMode,
    llmConfig,
    connectionStatus,
    llamaServerStatus,
    hardware,
    ragStatus,
    liveTokensPerSec,
    updateRoles,
    setModelModalOpen,
  } = useIdeStore();
  const { lang, t, toggleLanguage } = useT();

  const statusColor =
    connectionStatus === 'connected'
      ? 'bg-accent-success'
      : connectionStatus === 'error'
      ? 'bg-accent-danger'
      : 'bg-accent-warning';

  const activeModelLabel =
    llmConfig.backendMode === 'gguf_local'
      ? llamaServerStatus.model_path?.split(/[\\/]/).pop() || t.ggufNotLoaded
      : llmConfig.selectedModel || t.selectModel;

  return (
    <header className="h-11 shrink-0 bg-surface-panel border-b border-border-subtle px-3 flex items-center justify-between gap-3">
      {/* Brand + Mode Switcher */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 pr-2 border-r border-border-subtle">
          <div className="w-6 h-6 rounded-md bg-accent-primary/20 border border-accent-primary/40 flex items-center justify-center text-accent-primary">
            <Orbit className="w-4 h-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-ink-primary">
            LocalGravity
          </span>
          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface-elevated text-ink-muted border border-border-subtle">
            {t.badgeLocal}
          </span>
        </div>

        <nav
          aria-label="Workspace View Mode"
          className="flex items-center bg-surface-base p-0.5 rounded-lg border border-border-subtle"
        >
          <button
            type="button"
            onClick={() => setViewMode('editor')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewMode === 'editor'
                ? 'bg-surface-elevated text-ink-primary shadow-sm'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            {t.editorView}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('mission_control')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              viewMode === 'mission_control'
                ? 'bg-accent-primary/20 text-indigo-300 border border-accent-primary/30'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
            title="Ctrl+Shift+A"
          >
            <Radio className="w-3.5 h-3.5" />
            {t.missionControl}
            <kbd className="hidden md:inline-block ml-1 text-[10px] text-ink-muted font-mono">
              ^⇧A
            </kbd>
          </button>
        </nav>
      </div>

      {/* Center / Right Telemetry + Model Pill */}
      <div className="flex items-center gap-1.5">
        {/* RU / EN Language Switcher */}
        <button
          type="button"
          onClick={toggleLanguage}
          className="flex items-center gap-1 px-2 py-1 rounded-md bg-surface-base hover:bg-surface-hover border border-border-subtle text-[11px] font-mono text-ink-secondary hover:text-ink-primary transition-colors"
          title="Переключить язык интерфейса (RU / EN)"
        >
          <Languages className="w-3 h-3 text-accent-primary" />
          {lang.toUpperCase()}
        </button>

        {/* Quick FIM Autocomplete Toggle */}
        <button
          type="button"
          onClick={() => updateRoles({ fimEnabled: !llmConfig.roles.fimEnabled })}
          className={`hidden md:flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-mono transition-colors ${
            llmConfig.roles.fimEnabled
              ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
              : 'bg-surface-base border-border-subtle text-ink-muted hover:text-ink-secondary'
          }`}
          title={`${t.fimTooltip} (${llmConfig.roles.fimModel})`}
        >
          <Sparkles className="w-3 h-3" />
          {llmConfig.roles.fimEnabled ? t.fimOn : t.fimOff}
        </button>

        {/* Local RAG Index Status Pill */}
        <button
          type="button"
          onClick={() => setModelModalOpen(true, 'roles_rag')}
          className={`hidden lg:flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-mono transition-colors ${
            ragStatus.indexed
              ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
              : 'bg-surface-base border-border-subtle text-ink-muted hover:text-ink-secondary'
          }`}
          title={t.ragTooltip}
        >
          <Database className="w-3 h-3" />
          {ragStatus.indexed ? `RAG ${ragStatus.chunk_count}` : 'RAG'}
        </button>

        {/* Quick MCP & Themes Triggers */}
        <button
          type="button"
          onClick={() => setModelModalOpen(true, 'mcp')}
          className="hidden md:flex items-center gap-1 px-2 py-1 rounded-md bg-surface-base hover:bg-surface-hover border border-border-subtle text-[11px] font-mono text-ink-secondary transition-colors"
          title={t.mcpTooltip}
        >
          <Plug className="w-3 h-3 text-sky-400" />
          MCP
        </button>

        <button
          type="button"
          onClick={() => setModelModalOpen(true, 'themes')}
          className="p-1.5 rounded-md bg-surface-base hover:bg-surface-hover border border-border-subtle text-ink-secondary hover:text-ink-primary transition-colors"
          title={t.themesTooltip}
          aria-label={t.themesTooltip}
        >
          <Palette className="w-3.5 h-3.5" />
        </button>

        {/* Live Generation Speed */}
        <div
          className="hidden xl:flex items-center gap-1.5 px-2 py-1 rounded-md bg-surface-base border border-border-subtle text-xs font-mono text-ink-secondary"
          title="tok/s"
        >
          <Activity className="w-3.5 h-3.5 text-accent-primary" />
          <span>{liveTokensPerSec > 0 ? `${liveTokensPerSec.toFixed(1)} t/s` : '— t/s'}</span>
        </div>

        {/* Hardware RAM / VRAM HUD */}
        {hardware && (
          <div
            className="hidden xl:flex items-center gap-2 px-2 py-1 rounded-md bg-surface-base border border-border-subtle text-xs font-mono text-ink-secondary"
            title={hardware.gpu_name ?? hardware.gpu_backend}
          >
            <span className="flex items-center gap-1">
              <HardDrive className="w-3.5 h-3.5 text-ink-muted" />
              RAM {hardware.ram_used_gb.toFixed(1)}/{hardware.ram_total_gb.toFixed(0)}G
            </span>
            {hardware.vram_total_gb !== null && hardware.vram_total_gb !== undefined && (
              <span className="flex items-center gap-1 pl-2 border-l border-border-subtle text-emerald-400">
                <Cpu className="w-3.5 h-3.5" />
                VRAM {(hardware.vram_used_gb ?? 0).toFixed(1)}/{hardware.vram_total_gb.toFixed(0)}G
              </span>
            )}
          </div>
        )}

        {/* Local LLM Engine Button */}
        <button
          type="button"
          onClick={() => setModelModalOpen(true)}
          className="flex items-center gap-2 px-2.5 py-1 rounded-md bg-surface-elevated hover:bg-surface-hover border border-border-strong text-xs text-ink-primary transition-colors max-w-[230px]"
          title={t.modelBtnTooltip}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${statusColor}`} />
          <span className="truncate font-mono">{activeModelLabel}</span>
          <SlidersHorizontal className="w-3.5 h-3.5 text-ink-muted shrink-0" />
        </button>
      </div>
    </header>
  );
};
