import React, { useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { Save, Sparkles, TerminalSquare, X } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { completeLocalFim } from '@/lib/tauriBridge';
import { registerMonacoForThemes } from '@/lib/themeEngine';
import { useIdeStore } from '@/store/useIdeStore';

export const CodeEditorPane: React.FC = () => {
  const {
    tabs,
    activeTabId,
    setActiveTab,
    closeTab,
    updateActiveTabContent,
    saveActiveTab,
    isInlineEditOpen,
    setInlineEditOpen,
    isTerminalOpen,
    toggleTerminal,
    selectedEditorCode,
    setSelectedEditorCode,
    sendAgentPrompt,
  } = useIdeStore();

  const [inlinePrompt, setInlinePrompt] = useState('');
  const fimDisposableRef = useRef<{ dispose: () => void } | null>(null);
  const { t } = useT();
  const activeTab = tabs.find((tTab) => tTab.id === activeTabId);

  useEffect(() => {
    return () => {
      fimDisposableRef.current?.dispose();
    };
  }, []);

  const handleMount: OnMount = (editor, monaco) => {
    registerMonacoForThemes(monaco);

    editor.onDidChangeCursorSelection(() => {
      const model = editor.getModel();
      const sel = editor.getSelection();
      if (model && sel && !sel.isEmpty()) {
        setSelectedEditorCode(model.getValueInRange(sel));
      } else {
        setSelectedEditorCode('');
      }
    });

    // Save shortcut inside Monaco
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void saveActiveTab();
    });

    // Local Fill-In-the-Middle (FIM) inline ghost-text provider (Qwen Coder / DeepSeek Coder)
    fimDisposableRef.current?.dispose();
    fimDisposableRef.current = monaco.languages.registerInlineCompletionsProvider('*', {
      provideInlineCompletions: async (model, position, _context, token) => {
        const st = useIdeStore.getState();
        if (!st.llmConfig.roles.fimEnabled) {
          return { items: [] };
        }

        // Debounce rapid typing so local GPU isn't flooded
        await new Promise((resolve) => setTimeout(resolve, 480));
        if (token.isCancellationRequested) {
          return { items: [] };
        }

        const startLine = Math.max(1, position.lineNumber - 35);
        const endLine = Math.min(model.getLineCount(), position.lineNumber + 15);
        const prefix = model.getValueInRange({
          startLineNumber: startLine,
          startColumn: 1,
          endLineNumber: position.lineNumber,
          endColumn: position.column,
        });
        const suffix = model.getValueInRange({
          startLineNumber: position.lineNumber,
          startColumn: position.column,
          endLineNumber: endLine,
          endColumn: model.getLineMaxColumn(endLine),
        });

        if (prefix.trim().length < 4) {
          return { items: [] };
        }

        const baseUrl =
          st.llmConfig.backendMode === 'gguf_local' && st.llamaServerStatus.base_url
            ? st.llamaServerStatus.base_url
            : st.llmConfig.baseUrl;

        try {
          const completion = await completeLocalFim({
            base_url: baseUrl,
            api_key: st.llmConfig.apiKey || null,
            model: st.resolveModelForRole('fim'),
            prefix,
            suffix,
            max_tokens: 96,
          });

          if (!completion || token.isCancellationRequested) {
            return { items: [] };
          }

          return {
            items: [
              {
                insertText: completion,
                range: new monaco.Range(
                  position.lineNumber,
                  position.column,
                  position.lineNumber,
                  position.column
                ),
              },
            ],
          };
        } catch {
          return { items: [] };
        }
      },
      freeInlineCompletions: () => {},
    });
  };

  const handleInlineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlinePrompt.trim()) return;
    const target = selectedEditorCode || activeTab?.content || '';
    const prompt = inlinePrompt;
    setInlinePrompt('');
    setInlineEditOpen(false);
    await sendAgentPrompt(prompt, { inlineTarget: target });
  };

  return (
    <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface-base relative">
      {/* Editor Tab Strip */}
      <div className="h-9 shrink-0 bg-surface-panel border-b border-border-subtle flex items-center justify-between pr-2">
        <div className="flex items-center overflow-x-auto h-full">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`group h-full px-3 flex items-center gap-2 text-xs border-r border-border-subtle cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-surface-base text-ink-primary border-t-2 border-t-accent-primary'
                    : 'bg-surface-panel text-ink-secondary hover:bg-surface-elevated'
                }`}
              >
                <span className="font-mono">{tab.name}</span>
                {tab.isDirty && (
                  <span className="w-1.5 h-1.5 rounded-full bg-accent-warning" title="Unsaved" />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className="opacity-60 hover:opacity-100 p-0.5 rounded hover:bg-surface-hover"
                  aria-label={`Close ${tab.name}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setInlineEditOpen(true)}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] bg-accent-primary/15 hover:bg-accent-primary/25 text-indigo-300 border border-accent-primary/30 transition-colors"
            title={`${t.inlineTitle} (Ctrl+K)`}
          >
            <Sparkles className="w-3 h-3" />
            {t.editBtn}
            <kbd className="text-[10px] font-mono opacity-75">^K</kbd>
          </button>
          {activeTab && !activeTab.isVirtual && (
            <button
              type="button"
              onClick={() => void saveActiveTab()}
              className="p-1.5 rounded text-ink-secondary hover:text-ink-primary hover:bg-surface-hover"
              title="Save file (Ctrl+S)"
            >
              <Save className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Ctrl+K Inline AI Prompt Overlay */}
      {isInlineEditOpen && (
        <form
          onSubmit={handleInlineSubmit}
          className="absolute top-12 left-1/2 -translate-x-1/2 z-20 w-[min(560px,92%)] bg-surface-elevated border border-accent-primary/50 rounded-xl shadow-2xl p-2.5 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between text-[11px] text-ink-secondary px-1">
            <span className="flex items-center gap-1.5 text-indigo-300 font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              {t.inlineTitle} ({selectedEditorCode ? t.inlineSelection : activeTab?.name ?? t.inlineFile})
            </span>
            <button
              type="button"
              onClick={() => setInlineEditOpen(false)}
              className="text-ink-muted hover:text-ink-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              autoFocus
              type="text"
              value={inlinePrompt}
              onChange={(e) => setInlinePrompt(e.target.value)}
              placeholder={t.inlinePlaceholder}
              className="flex-1 bg-surface-base border border-border-subtle focus:border-accent-primary rounded-lg px-3 py-1.5 text-xs text-ink-primary outline-none"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-accent-primary hover:bg-indigo-500 text-xs font-medium text-white transition-colors"
            >
              {t.inlineGenerate}
            </button>
          </div>
        </form>
      )}

      {/* Monaco Code Surface */}
      <div className="flex-1 min-h-0">
        {activeTab ? (
          <Editor
            height="100%"
            path={activeTab.path}
            language={activeTab.language}
            value={activeTab.content}
            onChange={(value) => updateActiveTabContent(value ?? '')}
            beforeMount={(monaco) => registerMonacoForThemes(monaco)}
            onMount={handleMount}
            options={{
              fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
              fontSize: 13,
              lineHeight: 20,
              minimap: { enabled: true, scale: 1 },
              smoothScrolling: true,
              cursorBlinking: 'smooth',
              padding: { top: 12 },
              bracketPairColorization: { enabled: true },
              automaticLayout: true,
            }}
          />
        ) : (
          <div className="h-full flex items-center justify-center text-sm text-ink-muted">
            {t.noFileSelected}
          </div>
        )}
      </div>

      {/* Bottom Status Strip */}
      <footer className="h-6 shrink-0 bg-surface-panel border-t border-border-subtle px-3 flex items-center justify-between text-[11px] text-ink-muted font-mono">
        <div className="flex items-center gap-3">
          <span>{activeTab?.path ?? t.noFileOpen}</span>
          {activeTab && <span className="uppercase">{activeTab.language}</span>}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={toggleTerminal}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
              isTerminalOpen
                ? 'text-indigo-300 bg-accent-primary/15'
                : 'text-ink-muted hover:text-ink-primary'
            }`}
            title={t.hideTerminal}
          >
            <TerminalSquare className="w-3 h-3" />
            {t.terminalBtn}
          </button>
          <span>{t.hotkeyInline}</span>
          <span>{t.hotkeyAsk}</span>
          <span>{t.hotkeyMission}</span>
        </div>
      </footer>
    </section>
  );
};
