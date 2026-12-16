import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { RotateCcw, Sparkles, TerminalSquare, X } from 'lucide-react';
import { useT } from '@/lib/i18n';
import {
  isTauriRuntime,
  killTerminal,
  resizeTerminal,
  spawnTerminal,
  writeTerminal,
} from '@/lib/tauriBridge';
import { useIdeStore } from '@/store/useIdeStore';

export const TerminalPanel: React.FC = () => {
  const { workspaceRoot, setTerminalOpen, sendAgentPrompt } = useIdeStore();
  const { t } = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const sessionIdRef = useRef<string | null>(null);
  const recentOutputRef = useRef<string>('');
  const [statusLabel, setStatusLabel] = useState<'starting' | 'connected' | 'preview'>(
    'starting'
  );
  const [restartNonce, setRestartNonce] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12,
      lineHeight: 1.35,
      fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
      theme: {
        background: '#0b0d12',
        foreground: '#e2e8f0',
        cursor: '#818cf8',
        selectionBackground: '#312e8199',
        black: '#1e293b',
        red: '#f87171',
        green: '#4ade80',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#38bdf8',
        white: '#f8fafc',
      },
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    recentOutputRef.current = '';

    let disposed = false;

    const appendRecent = (chunk: string) => {
      // Strip ANSI escape codes for clean LLM context when sending errors to agent
      const clean = chunk.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
      recentOutputRef.current = (recentOutputRef.current + clean).slice(-4000);
    };

    if (isTauriRuntime()) {
      void spawnTerminal(
        workspaceRoot,
        term.cols || 100,
        term.rows || 14,
        (event) => {
          if (disposed) return;
          if (event.type === 'data') {
            term.write(event.chunk);
            appendRecent(event.chunk);
          } else if (event.type === 'exit') {
            term.writeln(`\r\n\x1b[90m[Shell exited with code ${event.code ?? 0}]\x1b[0m`);
          }
        }
      )
        .then((sid) => {
          if (disposed) {
            void killTerminal(sid);
            return;
          }
          sessionIdRef.current = sid;
          setStatusLabel('connected');
        })
        .catch((err) => {
          term.writeln(`\x1b[31mFailed to spawn local PTY: ${String(err)}\x1b[0m`);
        });

      const dataDisp = term.onData((data) => {
        if (sessionIdRef.current) {
          void writeTerminal(sessionIdRef.current, data);
        }
      });

      const observer = new ResizeObserver(() => {
        try {
          fit.fit();
          if (sessionIdRef.current) {
            void resizeTerminal(sessionIdRef.current, term.cols, term.rows);
          }
        } catch {
          // Ignore transient layout resize glitches
        }
      });
      observer.observe(el);

      return () => {
        disposed = true;
        observer.disconnect();
        dataDisp.dispose();
        if (sessionIdRef.current) {
          void killTerminal(sessionIdRef.current);
          sessionIdRef.current = null;
        }
        term.dispose();
      };
    } else {
      setStatusLabel('preview');
      term.writeln('\x1b[36mLocalGravity Integrated Terminal (Web Preview)\x1b[0m');
      term.writeln(
        '\x1b[90mRun via `npm run tauri dev` to attach a real native PowerShell/bash PTY.\x1b[0m\r\n'
      );
      term.write('\x1b[32mlocalgravity\x1b[0m \x1b[34m~\x1b[0m $ ');

      let line = '';
      const dataDisp = term.onData((data) => {
        if (data === '\r') {
          term.writeln('');
          if (line.trim()) {
            const msg = `[preview] Simulated execution of "${line.trim()}" (native PTY requires Tauri)`;
            term.writeln(`\x1b[90m${msg}\x1b[0m`);
            appendRecent(`$ ${line.trim()}\n${msg}\n`);
          }
          line = '';
          term.write('\x1b[32mlocalgravity\x1b[0m \x1b[34m~\x1b[0m $ ');
        } else if (data === '\u007f') {
          if (line.length > 0) {
            line = line.slice(0, -1);
            term.write('\b \b');
          }
        } else {
          line += data;
          term.write(data);
        }
      });

      const observer = new ResizeObserver(() => {
        try {
          fit.fit();
        } catch {
          // Ignore
        }
      });
      observer.observe(el);

      return () => {
        disposed = true;
        observer.disconnect();
        dataDisp.dispose();
        term.dispose();
      };
    }
  }, [workspaceRoot, restartNonce]);

  const handleSendToAgent = () => {
    const snippet = recentOutputRef.current.trim();
    const prompt = snippet
      ? `Analyze this recent terminal output and help fix any errors:\n\`\`\`\n${snippet.slice(-2500)}\n\`\`\``
      : 'Check my workspace build and test status using run_terminal_command.';
    void sendAgentPrompt(prompt, { includeActiveFile: false });
  };

  return (
    <section className="h-56 shrink-0 bg-surface-base border-t border-border-strong flex flex-col">
      <div className="h-8 shrink-0 bg-surface-panel border-b border-border-subtle px-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs">
          <TerminalSquare className="w-3.5 h-3.5 text-accent-primary" />
          <span className="font-medium text-ink-primary">{t.terminalTitle}</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-elevated border border-border-subtle text-ink-muted">
            {statusLabel === 'connected'
              ? t.ptyNative
              : statusLabel === 'preview'
              ? t.ptyPreview
              : t.ptyStarting}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleSendToAgent}
            className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-accent-primary/15 hover:bg-accent-primary/25 text-indigo-300 border border-accent-primary/30 transition-colors"
            title={t.sendOutputToAgent}
          >
            <Sparkles className="w-3 h-3" />
            {t.sendOutputToAgent}
          </button>

          <button
            type="button"
            onClick={() => setRestartNonce((n) => n + 1)}
            className="p-1 rounded text-ink-muted hover:text-ink-primary hover:bg-surface-hover"
            title={t.restartShell}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setTerminalOpen(false)}
            className="p-1 rounded text-ink-muted hover:text-ink-primary hover:bg-surface-hover"
            title={t.hideTerminal}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div ref={containerRef} className="flex-1 min-h-0 px-2 py-1 overflow-hidden" />
    </section>
  );
};
