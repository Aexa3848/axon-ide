import React, { useEffect, useState } from 'react';
import { Plug, Plus, Power, PowerOff, Trash2, Wrench } from 'lucide-react';
import { useT } from '@/lib/i18n';
import {
  mcpConnectServer,
  mcpDisconnectServer,
  mcpListServers,
  mcpRemoveServer,
  mcpUpsertServer,
} from '@/lib/tauriBridge';
import type { McpServerStatus } from '@/types/ide';

const MCP_TEMPLATES = [
  {
    name: 'Git',
    command: 'uvx',
    args: 'mcp-server-git --repository .',
  },
  {
    name: 'SQLite',
    command: 'uvx',
    args: 'mcp-server-sqlite --db-path ./app.db',
  },
  {
    name: 'Filesystem',
    command: 'npx',
    args: '-y @modelcontextprotocol/server-filesystem .',
  },
];

export const McpTab: React.FC = () => {
  const { t } = useT();
  const [servers, setServers] = useState<McpServerStatus[]>([]);
  const [name, setName] = useState('');
  const [command, setCommand] = useState('');
  const [argsText, setArgsText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const list = await mcpListServers();
      setServers(list);
    } catch {
      // Ignore in web preview
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !command.trim()) return;
    setError(null);
    const parsedArgs = argsText
      .trim()
      .split(/\s+/)
      .filter((s) => s.length > 0);
    try {
      const updated = await mcpUpsertServer({
        id: name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: name.trim(),
        command: command.trim(),
        args: parsedArgs,
        env: {},
        enabled: true,
      });
      setServers(updated);
      setName('');
      setCommand('');
      setArgsText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleConnect = async (srv: McpServerStatus) => {
    setBusyId(srv.config.id);
    setError(null);
    try {
      if (srv.connected) {
        await mcpDisconnectServer(srv.config.id);
      } else {
        await mcpConnectServer(srv.config.id);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (id: string) => {
    setError(null);
    try {
      const updated = await mcpRemoveServer(id);
      setServers(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border-subtle bg-surface-base p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Plug className="w-4 h-4 text-accent-primary" />
            <div>
              <h3 className="text-xs font-semibold text-ink-primary">{t.mcpAddTitle}</h3>
              <p className="text-[11px] text-ink-muted">{t.mcpAddSubtitle}</p>
            </div>
          </div>
        </div>

        {/* Quick Templates */}
        <div className="flex flex-wrap gap-1.5">
          {MCP_TEMPLATES.map((tpl) => (
            <button
              key={tpl.name}
              type="button"
              onClick={() => {
                setName(tpl.name);
                setCommand(tpl.command);
                setArgsText(tpl.args);
              }}
              className="text-[11px] px-2 py-0.5 rounded-md bg-surface-panel hover:bg-surface-hover border border-border-subtle text-ink-secondary"
            >
              {t.mcpPresetPrefix} {tpl.name}
            </button>
          ))}
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
          <label className="md:col-span-3 space-y-1">
            <span className="text-[11px] text-ink-secondary">{t.mcpNameLabel}</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="git"
              className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
            />
          </label>

          <label className="md:col-span-3 space-y-1">
            <span className="text-[11px] text-ink-secondary">{t.mcpCmdLabel}</span>
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="npx / uvx / python"
              className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
            />
          </label>

          <label className="md:col-span-4 space-y-1">
            <span className="text-[11px] text-ink-secondary">{t.mcpArgsLabel}</span>
            <input
              type="text"
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              placeholder="-y @modelcontextprotocol/server-git"
              className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none"
            />
          </label>

          <button
            type="submit"
            className="md:col-span-2 py-1.5 px-3 rounded-lg bg-accent-primary hover:bg-indigo-500 text-xs font-medium text-white flex items-center justify-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.mcpSaveBtn}
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg px-3 py-2 bg-red-950/35 border border-red-500/35 text-xs text-red-300 font-mono">
          {error}
        </div>
      )}

      {/* Configured MCP Servers */}
      <div className="space-y-2">
        {servers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border-strong p-5 text-center text-xs text-ink-muted">
            {t.mcpEmpty}
          </div>
        ) : (
          servers.map((srv) => (
            <div
              key={srv.config.id}
              className="rounded-xl border border-border-subtle bg-surface-base p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        srv.connected ? 'bg-emerald-400' : 'bg-ink-muted'
                      }`}
                    />
                    <span className="text-xs font-semibold text-ink-primary">
                      {srv.config.name}
                    </span>
                    <span className="text-[10px] font-mono text-ink-muted truncate">
                      {srv.config.command} {srv.config.args.join(' ')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === srv.config.id}
                    onClick={() => void handleToggleConnect(srv)}
                    className={`px-2.5 py-1 rounded-md text-xs flex items-center gap-1 border transition-colors ${
                      srv.connected
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
                    }`}
                  >
                    {srv.connected ? (
                      <>
                        <PowerOff className="w-3 h-3" />
                        {t.mcpDisconnect}
                      </>
                    ) : (
                      <>
                        <Power className="w-3 h-3" />
                        {busyId === srv.config.id ? t.mcpConnecting : t.mcpConnect}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRemove(srv.config.id)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-red-300 hover:bg-red-500/10"
                    title="Remove MCP server"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {srv.last_error && (
                <div className="text-[11px] font-mono text-red-300">{srv.last_error}</div>
              )}

              {srv.tools.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border-subtle">
                  {srv.tools.map((t) => (
                    <span
                      key={t.namespaced_name}
                      title={t.description}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-panel border border-border-subtle text-[10px] font-mono text-sky-300"
                    >
                      <Wrench className="w-2.5 h-2.5" />
                      {t.original_name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
