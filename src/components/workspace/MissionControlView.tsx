import React from 'react';
import { CheckCircle2, Layers, Radio, Sparkles } from 'lucide-react';
import { AgentSidebar } from '@/components/agent/AgentSidebar';
import { ArtifactPreviewCard } from '@/components/agent/ArtifactPreviewCard';
import { useT } from '@/lib/i18n';
import { useIdeStore } from '@/store/useIdeStore';

export const MissionControlView: React.FC = () => {
  const {
    activeMissionGoal,
    messages,
    decideArtifact,
    resolveModelForRole,
    setModelModalOpen,
  } = useIdeStore();
  const { t } = useT();

  const artifacts = messages.flatMap((m) =>
    (m.artifacts ?? []).map((artifact) => ({ messageId: m.id, artifact }))
  );

  const pendingCount = artifacts.filter((a) => a.artifact.status === 'pending').length;

  return (
    <main className="flex-1 min-h-0 flex bg-surface-base">
      {/* Left: Mission Agent Console */}
      <div className="flex-1 min-w-0 flex flex-col border-r border-border-subtle">
        <div className="px-5 py-3.5 bg-surface-panel/70 border-b border-border-subtle flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-indigo-300 font-semibold">
              <Radio className="w-3.5 h-3.5" />
              {t.mcSubtitle}
            </div>
            <h1 className="text-sm font-semibold text-ink-primary truncate mt-0.5">
              {activeMissionGoal}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setModelModalOpen(true, 'roles_rag')}
            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-hover border border-border-subtle text-xs text-ink-secondary font-mono"
          >
            {t.rolePlanner} ({resolveModelForRole('planner')})
          </button>
        </div>

        <AgentSidebar fullWidth />
      </div>

      {/* Right: Artifact Gate & Verification Board */}
      <section className="w-[480px] shrink-0 bg-surface-panel/40 flex flex-col">
        <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-accent-primary" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-primary">
              {t.artifactsBoard}
            </h2>
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-surface-elevated border border-border-subtle text-ink-secondary">
            {pendingCount} {t.pendingCount}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {artifacts.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 text-ink-muted gap-2">
              <Sparkles className="w-6 h-6 text-accent-primary/70" />
              <p className="text-xs">{t.emptyArtifacts}</p>
            </div>
          ) : (
            artifacts.map(({ messageId, artifact }) => (
              <ArtifactPreviewCard
                key={artifact.id}
                artifact={artifact}
                onDecision={(approved, feedback) =>
                  void decideArtifact(messageId, artifact.id, approved, feedback)
                }
              />
            ))
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-border-subtle bg-surface-panel flex items-center justify-between text-[11px] text-ink-muted">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            {t.gateActive}
          </span>
          <span className="font-mono">{t.fullyLocal}</span>
        </div>
      </section>
    </main>
  );
};
