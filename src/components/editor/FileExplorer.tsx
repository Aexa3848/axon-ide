import React, { useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2, Folder, FolderOpen } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { pickWorkspaceFolder } from '@/lib/tauriBridge';
import { useIdeStore } from '@/store/useIdeStore';
import type { FileEntry } from '@/types/ide';

const TreeNode: React.FC<{ entry: FileEntry; depth: number }> = ({ entry, depth }) => {
  const [expanded, setExpanded] = useState(depth < 2);
  const { tabs, activeTabId, openFile, setActiveTab } = useIdeStore();
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isSelected = activeTab?.path === entry.path;

  const handleClick = async () => {
    if (entry.is_dir) {
      setExpanded((prev) => !prev);
      return;
    }
    const existing = tabs.find((t) => t.path === entry.path);
    if (existing) {
      setActiveTab(existing.id);
    } else {
      try {
        await openFile(entry.path, entry.name);
      } catch {
        // Virtual demo file already handled above
      }
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={handleClick}
        style={{ paddingLeft: `${depth * 12 + 10}px` }}
        className={`w-full flex items-center gap-1.5 py-1 pr-2 text-left text-xs rounded transition-colors ${
          isSelected
            ? 'bg-accent-primary/20 text-indigo-200'
            : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
        }`}
      >
        {entry.is_dir ? (
          <>
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
            )}
            {expanded ? (
              <FolderOpen className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
            ) : (
              <Folder className="w-3.5 h-3.5 shrink-0 text-indigo-400/80" />
            )}
          </>
        ) : (
          <>
            <span className="w-3.5 shrink-0" />
            <FileCode2 className="w-3.5 h-3.5 shrink-0 text-sky-400/80" />
          </>
        )}
        <span className="truncate">{entry.name}</span>
      </button>

      {entry.is_dir && expanded && entry.children && (
        <div>
          {entry.children.map((child) => (
            <TreeNode key={child.path} entry={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
};

export const FileExplorer: React.FC = () => {
  const { workspaceRoot, fileTree, openWorkspaceRoot } = useIdeStore();
  const { t } = useT();

  const handleOpenFolder = async () => {
    const selected = await pickWorkspaceFolder();
    if (selected) {
      await openWorkspaceRoot(selected);
    }
  };

  return (
    <aside className="w-56 shrink-0 bg-surface-panel border-r border-border-subtle flex flex-col">
      <div className="h-9 px-3 border-b border-border-subtle flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          {t.explorerTitle}
        </span>
        <button
          type="button"
          onClick={handleOpenFolder}
          className="text-[11px] text-ink-secondary hover:text-ink-primary px-1.5 py-0.5 rounded hover:bg-surface-hover transition-colors"
          title={t.openFolderTooltip}
        >
          {t.openFolder}
        </button>
      </div>

      <div className="px-2 py-1.5 text-[11px] text-ink-muted truncate border-b border-border-subtle/60">
        {workspaceRoot ? workspaceRoot.split(/[\\/]/).pop() : 'demo-workspace'}
      </div>

      <div className="flex-1 overflow-y-auto py-1.5 px-1 space-y-0.5">
        {fileTree.map((entry) => (
          <TreeNode key={entry.path} entry={entry} depth={0} />
        ))}
      </div>
    </aside>
  );
};
