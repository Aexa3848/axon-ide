import React, { useState } from 'react';
import { Database, GitBranch, Search, Sparkles } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { ragSearch } from '@/lib/tauriBridge';
import { useIdeStore } from '@/store/useIdeStore';
import type { RagSearchHit } from '@/types/ide';

export const RolesAndRagTab: React.FC = () => {
  const {
    llmConfig,
    workspaceRoot,
    ragStatus,
    isIndexingRag,
    ragProgress,
    updateRoles,
    indexCurrentWorkspace,
  } = useIdeStore();
  const { t } = useT();

  const [testQuery, setTestQuery] = useState('');
  const [hits, setHits] = useState<RagSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const handleTestSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testQuery.trim()) return;
    setSearching(true);
    try {
      const results = await ragSearch(
        llmConfig.baseUrl,
        llmConfig.apiKey || null,
        testQuery.trim(),
        4
      );
      setHits(results);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Multi-Model Role Routing */}
      <div className="rounded-xl border border-border-subtle bg-surface-base p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-accent-primary shrink-0" />
            <div>
              <h3 className="text-xs font-semibold text-ink-primary">{t.routerTitle}</h3>
              <p className="text-[11px] text-ink-muted">{t.routerSubtitle}</p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={llmConfig.roles.enabled}
              onChange={(e) => updateRoles({ enabled: e.target.checked })}
              className="accent-indigo-500"
            />
            {t.enableRouting}
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[11px] text-ink-secondary">{t.plannerRoleLabel}</span>
            <input
              type="text"
              value={llmConfig.roles.plannerModel}
              onChange={(e) => updateRoles({ plannerModel: e.target.value })}
              placeholder="huihui_ai/deepseek-r1-abliterated:8b-0528-qwen3"
              className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-ink-secondary">{t.coderRoleLabel}</span>
            <input
              type="text"
              value={llmConfig.roles.coderModel}
              onChange={(e) => updateRoles({ coderModel: e.target.value })}
              placeholder="huihui_ai/qwen3-abliterated:8b"
              className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-ink-secondary">{t.fimRoleLabel}</span>
            <input
              type="text"
              value={llmConfig.roles.fimModel}
              onChange={(e) => updateRoles({ fimModel: e.target.value })}
              placeholder="qwen2.5-coder:1.5b"
              className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-ink-secondary self-end pb-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={llmConfig.roles.fimEnabled}
              onChange={(e) => updateRoles({ fimEnabled: e.target.checked })}
              className="accent-indigo-500"
            />
            <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            {t.enableFimLabel}
          </label>
        </div>
      </div>

      {/* Local Code RAG Indexer */}
      <div className="rounded-xl border border-border-subtle bg-surface-base p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <h3 className="text-xs font-semibold text-ink-primary">{t.ragTitle}</h3>
              <p className="text-[11px] text-ink-muted">{t.ragSubtitle}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={isIndexingRag}
            onClick={() => void indexCurrentWorkspace()}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white shrink-0"
          >
            {isIndexingRag ? t.indexingBtn : t.indexWorkspaceBtn}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
          <label className="block space-y-1">
            <span className="text-[11px] text-ink-secondary">{t.embeddingModelLabel}</span>
            <input
              type="text"
              value={llmConfig.roles.embeddingModel}
              onChange={(e) => updateRoles({ embeddingModel: e.target.value })}
              placeholder="nomic-embed-text"
              className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
            />
          </label>

          <div className="text-[11px] font-mono text-ink-secondary bg-surface-panel border border-border-subtle rounded-lg px-3 py-1.5">
            {ragStatus.indexed ? (
              <span>
                {t.ragIndexedText}{' '}
                <strong className="text-emerald-400">{ragStatus.chunk_count}</strong>{' '}
                {t.ragChunks} / {ragStatus.file_count} {t.ragFiles} ({ragStatus.mode})
              </span>
            ) : (
              <span className="text-ink-muted">
                {workspaceRoot ? t.ragNotIndexed : t.ragOpenFolderHint}
              </span>
            )}
          </div>
        </div>

        {ragProgress && isIndexingRag && (
          <div className="space-y-1">
            <div className="h-1.5 rounded-full bg-surface-panel overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{
                  width: `${
                    ragProgress.totalFiles > 0
                      ? Math.round((ragProgress.processedFiles / ragProgress.totalFiles) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <div className="text-[10px] font-mono text-ink-muted truncate">
              {ragProgress.processedFiles}/{ragProgress.totalFiles} {t.ragFiles} ·{' '}
              {ragProgress.chunksIndexed} {t.ragChunks} · {ragProgress.currentFile}
            </div>
          </div>
        )}

        {ragStatus.indexed && (
          <form onSubmit={handleTestSearch} className="space-y-2 pt-1 border-t border-border-subtle">
            <div className="flex gap-2">
              <input
                type="text"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                placeholder={t.ragTestPlaceholder}
                className="flex-1 bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1 text-xs outline-none"
              />
              <button
                type="submit"
                disabled={searching}
                className="px-2.5 py-1 rounded-lg bg-surface-elevated hover:bg-surface-hover border border-border-strong text-xs flex items-center gap-1"
              >
                <Search className="w-3.5 h-3.5" />
                {t.ragTestBtn}
              </button>
            </div>

            {hits.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {hits.map((h, i) => (
                  <div
                    key={`${h.file_path}-${h.start_line}-${i}`}
                    className="p-2 rounded bg-surface-panel border border-border-subtle text-[11px] font-mono"
                  >
                    <div className="flex justify-between text-sky-300">
                      <span>
                        {h.file_path}:{h.start_line}-{h.end_line}
                      </span>
                      <span className="text-emerald-400">{h.score.toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
