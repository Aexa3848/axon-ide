import React, { useEffect } from 'react';
import { AgentSidebar } from '@/components/agent/AgentSidebar';
import { CodeEditorPane } from '@/components/editor/CodeEditorPane';
import { FileExplorer } from '@/components/editor/FileExplorer';
import { TopBar } from '@/components/layout/TopBar';
import { LocalModelModal } from '@/components/llm/LocalModelModal';
import { TerminalPanel } from '@/components/terminal/TerminalPanel';
import { MissionControlView } from '@/components/workspace/MissionControlView';
import { useIdeStore } from '@/store/useIdeStore';

export const App: React.FC = () => {
  const {
    viewMode,
    isTerminalOpen,
    toggleViewMode,
    toggleTerminal,
    setInlineEditOpen,
    triggerChatFocus,
    refreshHardware,
    refreshModels,
    initThemes,
  } = useIdeStore();

  useEffect(() => {
    initThemes();
    void refreshModels();
  }, [initThemes, refreshModels]);

  // Poll native RAM / NVIDIA VRAM telemetry every 4 seconds
  useEffect(() => {
    void refreshHardware();
    const timer = window.setInterval(() => {
      void refreshHardware();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [refreshHardware]);

  // Global IDE Hotkeys: Ctrl+K, Ctrl+L, Ctrl+Shift+A, Ctrl+`
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (e.shiftKey && key === 'a') {
        e.preventDefault();
        toggleViewMode();
      } else if (!e.shiftKey && key === 'k') {
        e.preventDefault();
        setInlineEditOpen(true);
      } else if (!e.shiftKey && key === 'l') {
        e.preventDefault();
        triggerChatFocus();
      } else if (!e.shiftKey && e.code === 'Backquote') {
        e.preventDefault();
        toggleTerminal();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleViewMode, toggleTerminal, setInlineEditOpen, triggerChatFocus]);

  return (
    <div className="h-screen w-screen flex flex-col bg-surface-base text-ink-primary overflow-hidden">
      <TopBar />

      {viewMode === 'editor' ? (
        <main className="flex-1 min-h-0 flex">
          <FileExplorer />
          <div className="flex-1 min-w-0 flex flex-col">
            <CodeEditorPane />
            {isTerminalOpen && <TerminalPanel />}
          </div>
          <AgentSidebar />
        </main>
      ) : (
        <MissionControlView />
      )}

      <LocalModelModal />
    </div>
  );
};

export default App;
