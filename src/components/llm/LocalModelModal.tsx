import React, { useEffect, useRef } from 'react';
import {
  Cpu,
  Database,
  DownloadCloud,
  FolderOpen,
  Palette,
  Play,
  Plug,
  RefreshCw,
  Server,
  Square,
  X,
} from 'lucide-react';
import { ModelHubTab } from '@/components/llm/ModelHubTab';
import { RolesAndRagTab } from '@/components/llm/RolesAndRagTab';
import { McpTab } from '@/components/settings/McpTab';
import { ThemeTab } from '@/components/settings/ThemeTab';
import { useT } from '@/lib/i18n';
import { pickGgufFile } from '@/lib/tauriBridge';
import { ENDPOINT_PRESETS, useIdeStore } from '@/store/useIdeStore';
import type { EndpointPreset } from '@/types/ide';

const CTX_OPTIONS = [4096, 8192, 16384, 32768, 65536, 131072];

export const LocalModelModal: React.FC = () => {
  const {
    isModelModalOpen,
    settingsModalTab,
    setModelModalOpen,
    setSettingsModalTab,
    llmConfig,
    availableModels,
    isLoadingModels,
    connectionError,
    llamaServerStatus,
    updateLlmConfig,
    updateGgufConfig,
    applyEndpointPreset,
    refreshModels,
    launchGgufServer,
    shutdownGgufServer,
  } = useIdeStore();
  const { t } = useT();

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isModelModalOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isModelModalOpen && dialog.open) {
      dialog.close();
    }
  }, [isModelModalOpen]);

  const handleBrowseGguf = async () => {
    const filePath = await pickGgufFile();
    if (filePath) {
      updateGgufConfig({ model_path: filePath });
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={() => setModelModalOpen(false)}
      onClick={(e) => {
        if (e.target === dialogRef.current) setModelModalOpen(false);
      }}
      className="backdrop:bg-black/65 backdrop:backdrop-blur-sm bg-transparent p-0 max-w-3xl w-[94vw] text-ink-primary"
    >
      <div className="bg-surface-panel border border-border-strong rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink-primary">{t.modalTitle}</h2>
            <p className="text-xs text-ink-muted">{t.modalSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => setModelModalOpen(false)}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-hover"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 6 Navigation Tabs */}
        <div className="px-5 pt-3.5 grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSettingsModalTab('endpoint');
              updateLlmConfig({ backendMode: 'endpoint' });
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
              settingsModalTab === 'endpoint'
                ? 'bg-accent-primary/20 border-accent-primary/50 text-indigo-200'
                : 'bg-surface-base border-border-subtle text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Server className="w-3.5 h-3.5 shrink-0" />
            {t.tabEndpoint}
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsModalTab('gguf');
              updateLlmConfig({ backendMode: 'gguf_local' });
            }}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
              settingsModalTab === 'gguf'
                ? 'bg-accent-primary/20 border-accent-primary/50 text-indigo-200'
                : 'bg-surface-base border-border-subtle text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            {t.tabGguf}
          </button>

          <button
            type="button"
            onClick={() => setSettingsModalTab('hub')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
              settingsModalTab === 'hub'
                ? 'bg-accent-primary/20 border-accent-primary/50 text-indigo-200'
                : 'bg-surface-base border-border-subtle text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <DownloadCloud className="w-3.5 h-3.5 shrink-0" />
            {t.tabHub}
          </button>

          <button
            type="button"
            onClick={() => setSettingsModalTab('roles_rag')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
              settingsModalTab === 'roles_rag'
                ? 'bg-accent-primary/20 border-accent-primary/50 text-indigo-200'
                : 'bg-surface-base border-border-subtle text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Database className="w-3.5 h-3.5 shrink-0" />
            {t.tabRag}
          </button>

          <button
            type="button"
            onClick={() => setSettingsModalTab('mcp')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
              settingsModalTab === 'mcp'
                ? 'bg-accent-primary/20 border-accent-primary/50 text-indigo-200'
                : 'bg-surface-base border-border-subtle text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Plug className="w-3.5 h-3.5 shrink-0" />
            {t.tabMcp}
          </button>

          <button
            type="button"
            onClick={() => setSettingsModalTab('themes')}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
              settingsModalTab === 'themes'
                ? 'bg-accent-primary/20 border-accent-primary/50 text-indigo-200'
                : 'bg-surface-base border-border-subtle text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <Palette className="w-3.5 h-3.5 shrink-0" />
            {t.tabThemes}
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {settingsModalTab === 'endpoint' && (
            <>
              <div className="grid grid-cols-4 gap-2">
                {(Object.keys(ENDPOINT_PRESETS) as EndpointPreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyEndpointPreset(preset)}
                    className={`py-1.5 px-2 rounded-lg text-xs border transition-colors ${
                      llmConfig.preset === preset
                        ? 'bg-surface-elevated border-accent-primary text-ink-primary font-medium'
                        : 'bg-surface-base border-border-subtle text-ink-secondary hover:border-border-strong'
                    }`}
                  >
                    {ENDPOINT_PRESETS[preset].label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.baseUrlLabel}</span>
                  <input
                    type="text"
                    value={llmConfig.baseUrl}
                    onChange={(e) =>
                      updateLlmConfig({ baseUrl: e.target.value, preset: 'custom' })
                    }
                    className="w-full bg-surface-base border border-border-subtle focus:border-accent-primary rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.apiKeyLabel}</span>
                  <input
                    type="password"
                    value={llmConfig.apiKey}
                    onChange={(e) => updateLlmConfig({ apiKey: e.target.value })}
                    placeholder={t.apiKeyPlaceholder}
                    className="w-full bg-surface-base border border-border-subtle focus:border-accent-primary rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
                  />
                </label>
              </div>

              <div className="flex items-end gap-2">
                <label className="flex-1 space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.defaultModelLabel}</span>
                  {availableModels.length > 0 ? (
                    <select
                      value={llmConfig.selectedModel}
                      onChange={(e) => updateLlmConfig({ selectedModel: e.target.value })}
                      className="w-full bg-surface-base border border-border-subtle focus:border-accent-primary rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
                    >
                      {availableModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={llmConfig.selectedModel}
                      onChange={(e) => updateLlmConfig({ selectedModel: e.target.value })}
                      placeholder="huihui_ai/qwen3-abliterated:8b"
                      className="w-full bg-surface-base border border-border-subtle focus:border-accent-primary rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
                    />
                  )}
                </label>

                <button
                  type="button"
                  onClick={() => void refreshModels()}
                  disabled={isLoadingModels}
                  className="px-3 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-hover border border-border-strong text-xs flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingModels ? 'animate-spin' : ''}`} />
                  {t.discoverBtn}
                </button>
              </div>
            </>
          )}

          {settingsModalTab === 'gguf' && (
            <div className="space-y-3">
              <div className="flex items-end gap-2">
                <label className="flex-1 space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.ggufFileLabel}</span>
                  <input
                    type="text"
                    value={llmConfig.gguf.model_path}
                    onChange={(e) => updateGgufConfig({ model_path: e.target.value })}
                    placeholder="C:\models\Qwen4-35B-A3B-Q4_K_M.gguf"
                    className="w-full bg-surface-base border border-border-subtle focus:border-accent-primary rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleBrowseGguf()}
                  className="px-3 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-hover border border-border-strong text-xs flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  {t.browseBtn}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.llamaBinLabel}</span>
                  <input
                    type="text"
                    value={llmConfig.gguf.server_binary}
                    onChange={(e) => updateGgufConfig({ server_binary: e.target.value })}
                    className="w-full bg-surface-base border border-border-subtle rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.localPortLabel}</span>
                  <input
                    type="number"
                    value={llmConfig.gguf.port}
                    onChange={(e) =>
                      updateGgufConfig({ port: Number(e.target.value) || 8089 })
                    }
                    className="w-full bg-surface-base border border-border-subtle rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.ctxLengthLabel}</span>
                  <select
                    value={llmConfig.gguf.ctx_size}
                    onChange={(e) =>
                      updateGgufConfig({ ctx_size: Number(e.target.value) })
                    }
                    className="w-full bg-surface-base border border-border-subtle rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
                  >
                    {CTX_OPTIONS.map((ctx) => (
                      <option key={ctx} value={ctx}>
                        {ctx / 1024}K ({ctx})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-ink-secondary">
                    {t.gpuLayersLabel} (
                    {llmConfig.gguf.gpu_layers < 0
                      ? t.gpuLayersAll
                      : llmConfig.gguf.gpu_layers}
                    )
                  </span>
                  <input
                    type="range"
                    min={-1}
                    max={99}
                    value={llmConfig.gguf.gpu_layers}
                    onChange={(e) =>
                      updateGgufConfig({ gpu_layers: Number(e.target.value) })
                    }
                    className="w-full accent-indigo-500 mt-1.5"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-ink-secondary">{t.kvCacheLabel}</span>
                  <select
                    value={llmConfig.gguf.kv_cache_type}
                    onChange={(e) =>
                      updateGgufConfig({
                        kv_cache_type: e.target.value as 'f16' | 'q8_0' | 'q4_0',
                      })
                    }
                    className="w-full bg-surface-base border border-border-subtle rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
                  >
                    <option value="f16">{t.kvF16}</option>
                    <option value="q8_0">{t.kvQ8}</option>
                    <option value="q4_0">{t.kvQ4}</option>
                  </select>
                </label>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={llmConfig.gguf.flash_attn}
                    onChange={(e) => updateGgufConfig({ flash_attn: e.target.checked })}
                    className="accent-indigo-500"
                  />
                  {t.flashAttnLabel}
                </label>

                <div className="flex items-center gap-2">
                  {llamaServerStatus.running ? (
                    <button
                      type="button"
                      onClick={() => void shutdownGgufServer()}
                      className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs text-red-200 flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      {t.stopServerBtn} (PID {llamaServerStatus.pid})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void launchGgufServer()}
                      disabled={isLoadingModels}
                      className="px-3.5 py-1.5 rounded-lg bg-accent-primary hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {isLoadingModels ? t.loadingGgufBtn : t.launchServerBtn}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {settingsModalTab === 'hub' && (
            <ModelHubTab onSelectLocalGguf={() => setSettingsModalTab('gguf')} />
          )}

          {settingsModalTab === 'roles_rag' && <RolesAndRagTab />}

          {settingsModalTab === 'mcp' && <McpTab />}

          {settingsModalTab === 'themes' && <ThemeTab />}

          {/* Shared Sampling Parameters on Endpoint & GGUF tabs */}
          {(settingsModalTab === 'endpoint' || settingsModalTab === 'gguf') && (
            <div className="pt-3 border-t border-border-subtle grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-ink-secondary">
                  {t.temperatureLabel} ({llmConfig.temperature.toFixed(2)})
                </span>
                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.05}
                  value={llmConfig.temperature}
                  onChange={(e) => updateLlmConfig({ temperature: Number(e.target.value) })}
                  className="w-full accent-indigo-500"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-ink-secondary self-end pb-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={llmConfig.demoModeFallback}
                  onChange={(e) =>
                    updateLlmConfig({ demoModeFallback: e.target.checked })
                  }
                  className="accent-indigo-500"
                />
                {t.demoFallbackLabel}
              </label>
            </div>
          )}

          {connectionError && (
            <div className="rounded-lg px-3 py-2 bg-red-950/35 border border-red-500/35 text-xs text-red-300 font-mono">
              {connectionError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border-subtle bg-surface-base/60 flex justify-end">
          <button
            type="button"
            onClick={() => setModelModalOpen(false)}
            className="px-4 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-hover border border-border-strong text-xs font-medium text-ink-primary"
          >
            {t.doneBtn}
          </button>
        </div>
      </div>
    </dialog>
  );
};
