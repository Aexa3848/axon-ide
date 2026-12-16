import React, { useRef, useState } from 'react';
import { Check, FileCode, Palette, RotateCcw, Upload } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { parseVsCodeThemeJson } from '@/lib/themeEngine';
import { useIdeStore } from '@/store/useIdeStore';

export const ThemeTab: React.FC = () => {
  const {
    themes,
    activeThemeId,
    customCss,
    selectTheme,
    importTheme,
    setCustomCss,
  } = useIdeStore();
  const { t } = useT();

  const jsonInputRef = useRef<HTMLInputElement>(null);
  const cssInputRef = useRef<HTMLInputElement>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleImportVsCodeJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = parseVsCodeThemeJson(text, file.name.replace(/\.json$/i, ''));
      importTheme(parsed);
      setStatusMsg(`Imported & applied VS Code theme "${parsed.name}".`);
    } catch (err) {
      setErrorMsg(
        `Invalid VS Code theme JSON: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleImportCss = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCustomCss(text);
    setStatusMsg(`Applied custom CSS override from "${file.name}".`);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-accent-primary" />
          <div>
            <h3 className="text-xs font-semibold text-ink-primary">{t.themesTitle}</h3>
            <p className="text-[11px] text-ink-muted">{t.themesSubtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportVsCodeJson(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg bg-accent-primary/20 hover:bg-accent-primary/30 border border-accent-primary/40 text-xs text-indigo-200 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            {t.importVsCodeBtn}
          </button>

          <input
            ref={cssInputRef}
            type="file"
            accept=".css,text/css"
            onChange={(e) => void handleImportCss(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => cssInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg bg-surface-elevated hover:bg-surface-hover border border-border-strong text-xs text-ink-secondary flex items-center gap-1.5"
          >
            <FileCode className="w-3.5 h-3.5" />
            {t.loadCssBtn}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg px-3 py-2 bg-emerald-950/30 border border-emerald-500/35 text-xs text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg px-3 py-2 bg-red-950/35 border border-red-500/35 text-xs text-red-300 font-mono">
          {errorMsg}
        </div>
      )}

      {/* Theme Swatch Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {themes.map((theme) => {
          const isActive = theme.id === activeThemeId;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => selectTheme(theme.id)}
              className={`text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                isActive
                  ? 'border-accent-primary bg-accent-primary/10'
                  : 'border-border-subtle bg-surface-base hover:border-border-strong'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-ink-primary truncate">
                    {theme.name}
                  </span>
                  {theme.source === 'vscode-json' && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-elevated text-sky-300 font-mono">
                      VS Code
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    theme.cssVars['--lg-bg-base'],
                    theme.cssVars['--lg-bg-panel'],
                    theme.cssVars['--lg-accent-primary'],
                    theme.cssVars['--lg-text-primary'],
                  ].map((swatch, i) => (
                    <span
                      key={i}
                      style={{ backgroundColor: swatch }}
                      className="w-4 h-4 rounded-full border border-white/15"
                    />
                  ))}
                </div>
              </div>

              {isActive && (
                <span className="w-6 h-6 rounded-full bg-accent-primary/25 text-indigo-200 flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Live Custom CSS Override Editor */}
      <div className="rounded-xl border border-border-subtle bg-surface-base p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-ink-secondary">
            {t.customCssLabel}
          </span>
          {customCss && (
            <button
              type="button"
              onClick={() => setCustomCss('')}
              className="text-[11px] text-ink-muted hover:text-ink-primary flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              {t.resetCssBtn}
            </button>
          )}
        </div>
        <textarea
          rows={3}
          value={customCss}
          onChange={(e) => setCustomCss(e.target.value)}
          placeholder={`:root {\n  --lg-accent-primary: #22d3ee;\n}`}
          className="w-full bg-surface-panel border border-border-subtle focus:border-accent-primary rounded-lg p-2 text-[11px] font-mono text-ink-primary outline-none resize-y"
        />
      </div>
    </div>
  );
};
