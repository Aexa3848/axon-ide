import React, { useState } from 'react';
import { Check, FileDiff, FileText, Play, Terminal, X } from 'lucide-react';
import { useT } from '@/lib/i18n';
import type { ArtifactCard } from '@/types/ide';

interface ArtifactPreviewCardProps {
  artifact: ArtifactCard;
  onDecision: (approved: boolean, feedback?: string) => void;
}

const UnifiedDiffBody: React.FC<{ diff: string }> = ({ diff }) => {
  const lines = diff.split('\n');
  return (
    <div className="rounded-lg bg-surface-base border border-border-subtle text-[11px] font-mono max-h-56 overflow-y-auto select-text">
      {lines.map((line, idx) => {
        let rowStyle = 'text-ink-secondary';
        if (line.startsWith('+++') || line.startsWith('---')) {
          rowStyle = 'text-ink-muted bg-surface-panel/60 font-semibold';
        } else if (line.startsWith('@@')) {
          rowStyle = 'text-indigo-300 bg-indigo-950/35';
        } else if (line.startsWith('+')) {
          rowStyle = 'text-emerald-300 bg-emerald-950/35';
        } else if (line.startsWith('-')) {
          rowStyle = 'text-red-300 bg-red-950/35';
        }

        return (
          <div key={idx} className={`px-2.5 py-0.5 whitespace-pre ${rowStyle}`}>
            {line || ' '}
          </div>
        );
      })}
    </div>
  );
};

export const ArtifactPreviewCard: React.FC<ArtifactPreviewCardProps> = ({
  artifact,
  onDecision,
}) => {
  const [feedback, setFeedback] = useState('');
  const [showFeedback, setShowFeedback] = useState(false);
  const { t } = useT();

  const Icon =
    artifact.kind === 'diff_preview'
      ? FileDiff
      : artifact.kind === 'terminal_log' || artifact.kind === 'command_approval'
      ? Terminal
      : FileText;

  const badgeLabel =
    artifact.kind === 'diff_preview'
      ? t.kindDiff
      : artifact.kind === 'command_approval'
      ? t.kindCmd
      : artifact.kind === 'terminal_log'
      ? t.kindLog
      : t.kindPlan;

  const statusText =
    artifact.status === 'approved'
      ? t.statusApproved
      : artifact.status === 'rejected'
      ? t.statusRejected
      : artifact.status === 'info'
      ? t.statusInfo
      : t.statusPending;

  const statusClasses =
    artifact.status === 'approved'
      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
      : artifact.status === 'rejected'
      ? 'bg-red-500/15 text-red-300 border border-red-500/30'
      : artifact.status === 'info'
      ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30';

  return (
    <div className="rounded-xl border border-border-strong bg-surface-elevated overflow-hidden">
      <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between gap-2 bg-surface-panel/70">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="w-3.5 h-3.5 text-accent-primary shrink-0" />
          <span className="text-[10px] uppercase tracking-wider font-semibold text-indigo-300 shrink-0">
            {badgeLabel}
          </span>
          <span className="text-xs font-medium text-ink-primary truncate">
            {artifact.title}
          </span>
        </div>

        <span
          className={`text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded shrink-0 ${statusClasses}`}
        >
          {statusText}
        </span>
      </div>

      <div className="p-3 space-y-2">
        <p className="text-xs text-ink-secondary">{artifact.summary}</p>

        {artifact.files && artifact.files.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {artifact.files.map((file) => (
              <span
                key={file}
                className="text-[11px] font-mono px-2 py-0.5 rounded bg-surface-base border border-border-subtle text-sky-300"
              >
                {file}
              </span>
            ))}
          </div>
        )}

        {artifact.kind === 'diff_preview' ? (
          <UnifiedDiffBody diff={artifact.body} />
        ) : (
          <pre className="p-2.5 rounded-lg bg-surface-base border border-border-subtle text-[11px] font-mono text-ink-secondary whitespace-pre-wrap max-h-48 overflow-y-auto select-text">
            {artifact.body}
          </pre>
        )}

        {artifact.status === 'pending' && (
          <div className="space-y-2 pt-1">
            {showFeedback && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder={t.feedbackPlaceholder}
                  className="flex-1 bg-surface-base border border-border-subtle focus:border-accent-primary rounded-md px-2.5 py-1 text-xs text-ink-primary outline-none"
                />
                <button
                  type="button"
                  onClick={() => onDecision(false, feedback)}
                  className="px-2.5 py-1 rounded-md text-xs bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/35"
                >
                  {t.sendRejection}
                </button>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  if (showFeedback) {
                    onDecision(false, feedback);
                  } else {
                    setShowFeedback(true);
                  }
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs text-ink-secondary hover:text-red-300 hover:bg-red-500/10 border border-border-subtle transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                {showFeedback ? t.rejectBtn : t.rejectReviseBtn}
              </button>
              <button
                type="button"
                onClick={() => onDecision(true)}
                className="flex items-center gap-1 px-3 py-1 rounded-md text-xs font-medium bg-accent-primary hover:bg-indigo-500 text-white transition-colors"
              >
                {artifact.kind === 'command_approval' ? (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {t.approveRun}
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    {artifact.kind === 'diff_preview' ? t.approveApply : t.approveBtn}
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
