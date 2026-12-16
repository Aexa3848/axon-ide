import React, { useEffect, useState } from 'react';
import { Brain, ChevronDown, ChevronRight } from 'lucide-react';
import { useT } from '@/lib/i18n';

interface ThinkBlockProps {
  thinking: string;
  isThinking: boolean;
  durationMs?: number;
}

export const ThinkBlock: React.FC<ThinkBlockProps> = ({
  thinking,
  isThinking,
  durationMs,
}) => {
  const [expanded, setExpanded] = useState(isThinking);
  const { t } = useT();

  useEffect(() => {
    if (isThinking) {
      setExpanded(true);
    }
  }, [isThinking]);

  if (!thinking && !isThinking) return null;

  const seconds = durationMs ? (durationMs / 1000).toFixed(1) : null;

  return (
    <div className="rounded-lg border border-purple-500/25 bg-purple-950/15 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between text-xs text-purple-300 hover:bg-purple-500/10 transition-colors"
      >
        <span className="flex items-center gap-1.5 font-medium">
          <Brain className={`w-3.5 h-3.5 ${isThinking ? 'animate-pulse-soft text-purple-400' : ''}`} />
          {isThinking ? t.thinkingActive : t.thoughtProcess}
          {seconds && (
            <span className="text-[11px] font-mono text-purple-400/75">
              {seconds}s
            </span>
          )}
        </span>
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-purple-400/80" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-purple-400/80" />
        )}
      </button>

      {expanded && (
        <div className="px-3 py-2 border-t border-purple-500/20 text-[11px] leading-relaxed font-mono text-purple-200/80 whitespace-pre-wrap max-h-56 overflow-y-auto select-text">
          {thinking || t.streamingThoughts}
        </div>
      )}
    </div>
  );
};
