import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  HardDriveDownload,
  Pause,
  Play,
  Search,
} from 'lucide-react';
import { useT } from '@/lib/i18n';
import {
  hfDownloadGguf,
  hfListGgufFiles,
  hfListLocalModels,
  hfPauseDownload,
  hfSearchGguf,
} from '@/lib/tauriBridge';
import { useIdeStore } from '@/store/useIdeStore';
import type { HfGgufFile, HfRepoSummary, LocalGgufEntry } from '@/types/ide';

const QUICK_QUERIES = [
  'Qwen4-35B-A3B abliterated GGUF',
  'Qwen4-35B-A3B GGUF',
  'Qwen3.5 abliterated GGUF',
  'Qwen3-Coder abliterated GGUF',
  'DeepSeek-R1-0528 abliterated GGUF',
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
}

interface DownloadState {
  id: string;
  filename: string;
  percent: number;
  speedMbps: number;
  downloadedBytes: number;
  totalBytes: number;
  status: 'downloading' | 'paused' | 'completed' | 'error';
  message?: string;
}

export const ModelHubTab: React.FC<{ onSelectLocalGguf: (path: string) => void }> = ({
  onSelectLocalGguf,
}) => {
  const { updateGgufConfig, updateLlmConfig } = useIdeStore();
  const { t } = useT();
  const [query, setQuery] = useState('Qwen4-35B-A3B abliterated GGUF');
  const [repos, setRepos] = useState<HfRepoSummary[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  const [files, setFiles] = useState<HfGgufFile[]>([]);
  const [localModels, setLocalModels] = useState<LocalGgufEntry[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [hubError, setHubError] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<Record<string, DownloadState>>({});

  const refreshLocal = async () => {
    try {
      const list = await hfListLocalModels();
      setLocalModels(list);
    } catch {
      // Ignore in web preview
    }
  };

  useEffect(() => {
    void refreshLocal();
  }, []);

  const handleSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (overrideQuery) setQuery(overrideQuery);
    setLoadingRepos(true);
    setHubError(null);
    setSelectedRepo(null);
    setFiles([]);
    try {
      const results = await hfSearchGguf(q);
      setRepos(results);
    } catch (err) {
      setHubError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingRepos(false);
    }
  };

  const handleInspectRepo = async (repoId: string) => {
    setSelectedRepo(repoId);
    setLoadingFiles(true);
    setHubError(null);
    try {
      const list = await hfListGgufFiles(repoId);
      setFiles(list);
    } catch (err) {
      setHubError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingFiles(false);
    }
  };

  const handleStartDownload = async (repoId: string, file: HfGgufFile) => {
    const dlId = `${repoId}/${file.path}`;
    setDownloads((prev) => ({
      ...prev,
      [dlId]: {
        id: dlId,
        filename: file.filename,
        percent: prev[dlId]?.percent ?? 0,
        speedMbps: 0,
        downloadedBytes: prev[dlId]?.downloadedBytes ?? 0,
        totalBytes: file.size_bytes,
        status: 'downloading',
      },
    }));

    try {
      await hfDownloadGguf(dlId, repoId, file.path, null, (ev) => {
        if (ev.type === 'progress') {
          setDownloads((prev) => ({
            ...prev,
            [dlId]: {
              id: dlId,
              filename: ev.filename,
              percent: ev.percent,
              speedMbps: ev.speed_mbps,
              downloadedBytes: ev.downloaded_bytes,
              totalBytes: ev.total_bytes,
              status: 'downloading',
            },
          }));
        } else if (ev.type === 'paused') {
          setDownloads((prev) => ({
            ...prev,
            [dlId]: {
              ...prev[dlId],
              downloadedBytes: ev.downloaded_bytes,
              speedMbps: 0,
              status: 'paused',
            },
          }));
          void refreshLocal();
        } else if (ev.type === 'completed') {
          setDownloads((prev) => ({
            ...prev,
            [dlId]: {
              ...prev[dlId],
              percent: 100,
              speedMbps: 0,
              downloadedBytes: ev.total_bytes,
              totalBytes: ev.total_bytes,
              status: 'completed',
              message: ev.file_path,
            },
          }));
          void refreshLocal();
        } else if (ev.type === 'error') {
          setDownloads((prev) => ({
            ...prev,
            [dlId]: {
              ...prev[dlId],
              status: 'error',
              message: ev.message,
            },
          }));
        }
      });
    } catch (err) {
      setHubError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUseDownloaded = (fullPath: string) => {
    updateGgufConfig({ model_path: fullPath });
    updateLlmConfig({ backendMode: 'gguf_local' });
    onSelectLocalGguf(fullPath);
  };

  return (
    <div className="space-y-3">
      {/* Search Bar + Qwen / DeepSeek quick chips */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSearch();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.hubSearchPlaceholder}
          className="flex-1 bg-surface-base border border-border-subtle focus:border-accent-primary rounded-lg px-3 py-1.5 text-xs font-mono outline-none"
        />
        <button
          type="submit"
          disabled={loadingRepos}
          className="px-3 py-1.5 rounded-lg bg-accent-primary hover:bg-indigo-500 text-xs font-medium text-white flex items-center gap-1.5"
        >
          <Search className="w-3.5 h-3.5" />
          {loadingRepos ? t.hubSearching : t.hubSearchBtn}
        </button>
      </form>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_QUERIES.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => void handleSearch(chip)}
            className="text-[11px] px-2 py-0.5 rounded-md bg-surface-base hover:bg-surface-hover border border-border-subtle text-ink-secondary"
          >
            {chip}
          </button>
        ))}
      </div>

      {hubError && (
        <div className="rounded-lg px-3 py-2 bg-red-950/35 border border-red-500/35 text-xs text-red-300 font-mono">
          {hubError}
        </div>
      )}

      {/* Split Browser: Repos + Quantization Files */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-border-subtle bg-surface-base p-2 space-y-1 max-h-56 overflow-y-auto">
          <div className="text-[10px] uppercase tracking-wider text-ink-muted px-1.5 py-0.5">
            {t.hubReposTitle} ({repos.length})
          </div>
          {repos.length === 0 ? (
            <div className="text-xs text-ink-muted p-3 text-center">
              {t.hubEmptyRepos}
            </div>
          ) : (
            repos.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void handleInspectRepo(r.id)}
                className={`w-full text-left px-2 py-1.5 rounded-lg text-xs transition-colors ${
                  selectedRepo === r.id
                    ? 'bg-accent-primary/20 text-indigo-200 border border-accent-primary/35'
                    : 'hover:bg-surface-hover text-ink-secondary'
                }`}
              >
                <div className="font-mono truncate text-ink-primary">{r.id}</div>
                <div className="text-[10px] text-ink-muted mt-0.5">
                  ↓ {r.downloads.toLocaleString()} · ♥ {r.likes.toLocaleString()}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="rounded-xl border border-border-subtle bg-surface-base p-2 space-y-1.5 max-h-56 overflow-y-auto">
          <div className="text-[10px] uppercase tracking-wider text-ink-muted px-1.5 py-0.5">
            {t.hubQuantsTitle} {selectedRepo ? `(${files.length})` : ''}
          </div>
          {loadingFiles ? (
            <div className="text-xs text-ink-muted p-3 text-center">{t.hubLoadingFiles}</div>
          ) : files.length === 0 ? (
            <div className="text-xs text-ink-muted p-3 text-center">
              {t.hubEmptyFiles}
            </div>
          ) : (
            files.map((f) => {
              const dlId = `${selectedRepo}/${f.path}`;
              const dl = downloads[dlId];
              return (
                <div
                  key={f.path}
                  className="p-2 rounded-lg bg-surface-panel border border-border-subtle space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono text-ink-primary truncate" title={f.filename}>
                        {f.filename}
                      </div>
                      <div className="text-[10px] text-ink-muted flex items-center gap-2 mt-0.5">
                        <span className="px-1.5 py-0.2 rounded bg-indigo-500/15 text-indigo-300 font-mono">
                          {f.quant}
                        </span>
                        <span>{formatBytes(f.size_bytes)}</span>
                        <span>~{f.est_vram_gb.toFixed(1)}G VRAM</span>
                      </div>
                    </div>

                    {dl?.status === 'downloading' ? (
                      <button
                        type="button"
                        onClick={() => void hfPauseDownload(dlId)}
                        className="px-2 py-1 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[11px] flex items-center gap-1 shrink-0"
                      >
                        <Pause className="w-3 h-3" />
                        {t.hubPause}
                      </button>
                    ) : dl?.status === 'completed' && dl.message ? (
                      <button
                        type="button"
                        onClick={() => handleUseDownloaded(dl.message!)}
                        className="px-2 py-1 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[11px] flex items-center gap-1 shrink-0"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {t.hubUse}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => selectedRepo && void handleStartDownload(selectedRepo, f)}
                        className="px-2 py-1 rounded-md bg-accent-primary/20 hover:bg-accent-primary/30 text-indigo-200 border border-accent-primary/40 text-[11px] flex items-center gap-1 shrink-0"
                      >
                        {dl?.status === 'paused' ? (
                          <>
                            <Play className="w-3 h-3" />
                            {t.hubResume}
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3" />
                            {t.hubGet}
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {dl && (
                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full bg-surface-base overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            dl.status === 'error'
                              ? 'bg-red-500'
                              : dl.status === 'completed'
                              ? 'bg-emerald-500'
                              : 'bg-accent-primary'
                          }`}
                          style={{ width: `${Math.min(100, dl.percent).toFixed(1)}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-mono text-ink-muted">
                        <span>
                          {dl.status === 'paused'
                            ? t.hubPausedNote
                            : dl.status === 'error'
                            ? dl.message
                            : `${dl.percent.toFixed(1)}%`}
                        </span>
                        {dl.speedMbps > 0 && <span>{dl.speedMbps.toFixed(1)} MB/s</span>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Downloaded Local GGUF Cache */}
      {localModels.length > 0 && (
        <div className="rounded-xl border border-border-subtle bg-surface-base p-2.5 space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
            <HardDriveDownload className="w-3.5 h-3.5 text-emerald-400" />
            {t.hubDownloadedTitle}
          </div>
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {localModels.map((m) => (
              <div
                key={m.path}
                className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-surface-panel text-xs"
              >
                <span className="font-mono truncate text-ink-primary">
                  {m.filename}{' '}
                  <span className="text-ink-muted">({formatBytes(m.size_bytes)})</span>
                </span>
                {!m.is_partial ? (
                  <button
                    type="button"
                    onClick={() => handleUseDownloaded(m.path)}
                    className="px-2 py-0.5 rounded bg-accent-primary/20 text-indigo-300 border border-accent-primary/35 text-[11px] shrink-0"
                  >
                    {t.hubLoadInLlama}
                  </button>
                ) : (
                  <span className="text-[10px] text-amber-300 font-mono">{t.hubPartial}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
