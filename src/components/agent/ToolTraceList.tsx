import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { ToolExecutionTrace } from '@/types/ide';

interface ToolTraceListProps {
  traces: ToolExecutionTrace[];
}

const ToolTraceRow: React.FC<{ trace: ToolExecutionTrace }> = ({ trace }) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-border-subtle bg-surface-base/90 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] hover:bg-surface-hover/60 transition-colors"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {trace.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 text-accent-primary animate-spin shrink-0" />
          ) : trace.status === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
          )}
          <Wrench className="w-3 h-3 text-ink-muted shrink-0" />
          <span className="font-mono font-medium text-sky-300 shrink-0">{trace.name}</span>
          <span className="font-mono text-ink-muted truncate">{trace.argumentsPreview}</span>
        </span>

        <span className="flex items-center gap-1.5 shrink-0 text-ink-muted font-mono">
          {trace.durationMs !== undefined && <span>{trace.durationMs}ms</span>}
          {open ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </span>
      </button>

      {open && (
        <div className="px-2.5 py-2 border-t border-border-subtle space-y-1.5 text-[11px] font-mono">
          <div>
            <span className="text-ink-muted">Args: </span>
            <span className="text-ink-secondary break-all">{trace.argumentsPreview}</span>
          </div>
          {trace.outputPreview && (
            <pre className="p-2 rounded bg-surface-panel border border-border-subtle text-ink-secondary whitespace-pre-wrap max-h-36 overflow-y-auto select-text">
              {trace.outputPreview}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};

export const ToolTraceList: React.FC<ToolTraceListProps> = ({ traces }) => {
  if (!traces || traces.length === 0) return null;

  return (
    <div className="space-y-1.5">
      {traces.map((t) => (
        <ToolTraceRow key={t.callId} trace={t} />
      ))}
    </div>
  );
};
