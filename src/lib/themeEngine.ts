import type { Monaco } from '@monaco-editor/react';

export interface IdeThemeDefinition {
  id: string;
  name: string;
  source: 'builtin' | 'vscode-json';
  base: 'vs-dark' | 'vs';
  cssVars: {
    '--lg-bg-base': string;
    '--lg-bg-panel': string;
    '--lg-bg-elevated': string;
    '--lg-bg-hover': string;
    '--lg-border-subtle': string;
    '--lg-border-strong': string;
    '--lg-text-primary': string;
    '--lg-text-secondary': string;
    '--lg-text-muted': string;
    '--lg-accent-primary': string;
    '--lg-accent-glow': string;
    '--lg-accent-think': string;
  };
  monacoColors: Record<string, string>;
  monacoRules: Array<{ token: string; foreground?: string; fontStyle?: string }>;
}

export const BUILTIN_THEMES: IdeThemeDefinition[] = [
  {
    id: 'antigravity-obsidian',
    name: 'Antigravity Obsidian',
    source: 'builtin',
    base: 'vs-dark',
    cssVars: {
      '--lg-bg-base': '#0b0d12',
      '--lg-bg-panel': '#11141c',
      '--lg-bg-elevated': '#171b26',
      '--lg-bg-hover': '#1f2535',
      '--lg-border-subtle': 'rgba(148, 163, 184, 0.12)',
      '--lg-border-strong': 'rgba(148, 163, 184, 0.24)',
      '--lg-text-primary': '#eef2ff',
      '--lg-text-secondary': '#9aa5be',
      '--lg-text-muted': '#64708a',
      '--lg-accent-primary': '#6366f1',
      '--lg-accent-glow': 'rgba(99, 102, 241, 0.25)',
      '--lg-accent-think': '#a855f7',
    },
    monacoColors: {
      'editor.background': '#0b0d12',
      'editor.foreground': '#eef2ff',
      'editor.lineHighlightBackground': '#141926',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.selectionBackground': '#312e8199',
      'editorCursor.foreground': '#818cf8',
    },
    monacoRules: [
      { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
      { token: 'keyword', foreground: '818cf8' },
      { token: 'string', foreground: '34d399' },
      { token: 'type', foreground: '38bdf8' },
      { token: 'number', foreground: 'fbbf24' },
    ],
  },
  {
    id: 'tokyo-night-storm',
    name: 'Tokyo Night Storm',
    source: 'builtin',
    base: 'vs-dark',
    cssVars: {
      '--lg-bg-base': '#1a1b26',
      '--lg-bg-panel': '#1f2335',
      '--lg-bg-elevated': '#24283b',
      '--lg-bg-hover': '#292e42',
      '--lg-border-subtle': 'rgba(169, 177, 214, 0.14)',
      '--lg-border-strong': 'rgba(169, 177, 214, 0.28)',
      '--lg-text-primary': '#c0caf5',
      '--lg-text-secondary': '#9aa5ce',
      '--lg-text-muted': '#565f89',
      '--lg-accent-primary': '#7aa2f7',
      '--lg-accent-glow': 'rgba(122, 162, 247, 0.25)',
      '--lg-accent-think': '#bb9af7',
    },
    monacoColors: {
      'editor.background': '#1a1b26',
      'editor.foreground': '#c0caf5',
      'editor.lineHighlightBackground': '#24283b',
      'editorLineNumber.foreground': '#3b4261',
      'editorLineNumber.activeForeground': '#737aa2',
      'editor.selectionBackground': '#33467c',
      'editorCursor.foreground': '#7aa2f7',
    },
    monacoRules: [
      { token: 'comment', foreground: '565f89', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'bb9af7' },
      { token: 'string', foreground: '9ece6a' },
      { token: 'type', foreground: '2ac3de' },
      { token: 'number', foreground: 'ff9e64' },
    ],
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    source: 'builtin',
    base: 'vs-dark',
    cssVars: {
      '--lg-bg-base': '#1e1e2e',
      '--lg-bg-panel': '#181825',
      '--lg-bg-elevated': '#252538',
      '--lg-bg-hover': '#313244',
      '--lg-border-subtle': 'rgba(180, 190, 254, 0.14)',
      '--lg-border-strong': 'rgba(180, 190, 254, 0.28)',
      '--lg-text-primary': '#cdd6f4',
      '--lg-text-secondary': '#a6adc8',
      '--lg-text-muted': '#6c7086',
      '--lg-accent-primary': '#cba6f7',
      '--lg-accent-glow': 'rgba(203, 166, 247, 0.24)',
      '--lg-accent-think': '#f5c2e7',
    },
    monacoColors: {
      'editor.background': '#1e1e2e',
      'editor.foreground': '#cdd6f4',
      'editor.lineHighlightBackground': '#2a2b3d',
      'editorLineNumber.foreground': '#585b70',
      'editorLineNumber.activeForeground': '#b4befe',
      'editor.selectionBackground': '#45475a',
      'editorCursor.foreground': '#f5e0dc',
    },
    monacoRules: [
      { token: 'comment', foreground: '6c7086', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'cba6f7' },
      { token: 'string', foreground: 'a6e3a1' },
      { token: 'type', foreground: 'f9e2af' },
      { token: 'number', foreground: 'fab387' },
    ],
  },
  {
    id: 'gruvbox-dark-hard',
    name: 'Gruvbox Dark Hard',
    source: 'builtin',
    base: 'vs-dark',
    cssVars: {
      '--lg-bg-base': '#1d2021',
      '--lg-bg-panel': '#282828',
      '--lg-bg-elevated': '#32302f',
      '--lg-bg-hover': '#3c3836',
      '--lg-border-subtle': 'rgba(235, 219, 178, 0.13)',
      '--lg-border-strong': 'rgba(235, 219, 178, 0.26)',
      '--lg-text-primary': '#ebdbb2',
      '--lg-text-secondary': '#bdae93',
      '--lg-text-muted': '#928374',
      '--lg-accent-primary': '#fe8019',
      '--lg-accent-glow': 'rgba(254, 128, 25, 0.25)',
      '--lg-accent-think': '#d3869b',
    },
    monacoColors: {
      'editor.background': '#1d2021',
      'editor.foreground': '#ebdbb2',
      'editor.lineHighlightBackground': '#282828',
      'editorLineNumber.foreground': '#665c54',
      'editorLineNumber.activeForeground': '#fabd2f',
      'editor.selectionBackground': '#504945',
      'editorCursor.foreground': '#fe8019',
    },
    monacoRules: [
      { token: 'comment', foreground: '928374', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'fb4934' },
      { token: 'string', foreground: 'b8bb26' },
      { token: 'type', foreground: 'fabd2f' },
      { token: 'number', foreground: 'd3869b' },
    ],
  },
];

let registeredMonaco: Monaco | null = null;
let currentActiveTheme: IdeThemeDefinition = BUILTIN_THEMES[0];

export function registerMonacoForThemes(monaco: Monaco): void {
  registeredMonaco = monaco;
  applyThemeToMonaco(currentActiveTheme);
}

function applyThemeToMonaco(theme: IdeThemeDefinition): void {
  if (!registeredMonaco) return;
  const monacoThemeName = `lg-${theme.id.replace(/[^a-zA-Z0-9-]/g, '-')}`;
  registeredMonaco.editor.defineTheme(monacoThemeName, {
    base: theme.base,
    inherit: true,
    rules: theme.monacoRules,
    colors: theme.monacoColors,
  });
  registeredMonaco.editor.setTheme(monacoThemeName);
}

export function applyIdeTheme(theme: IdeThemeDefinition): void {
  currentActiveTheme = theme;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.cssVars)) {
    root.style.setProperty(key, value);
  }
  applyThemeToMonaco(theme);
}

export function applyCustomCssOverride(cssText: string): void {
  const id = 'localgravity-custom-theme-css';
  let styleEl = document.getElementById(id) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = id;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = cssText;
}

function stripJsoncCommentsAndTrailingCommas(raw: string): string {
  // Remove /* ... */ and // ... comments outside strings, plus trailing commas
  let out = '';
  let inString = false;
  let escape = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
    } else if (ch === '/' && next === '/') {
      i += 2;
      while (i < raw.length && raw[i] !== '\n') i += 1;
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
      i += 2;
    } else {
      out += ch;
      i += 1;
    }
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

function stripHash(hex?: string): string | undefined {
  if (!hex || typeof hex !== 'string') return undefined;
  return hex.replace(/^#/, '').slice(0, 6);
}

interface VsCodeRawTheme {
  name?: string;
  type?: string;
  colors?: Record<string, string>;
  tokenColors?: Array<{
    scope?: string | string[];
    settings?: { foreground?: string; fontStyle?: string };
  }>;
}

/**
 * Parses a standard VS Code Color Theme JSON / JSONC file and converts both workbench colors
 * and TextMate tokenColors into a live LocalGravity + Monaco Editor theme.
 */
export function parseVsCodeThemeJson(
  rawText: string,
  fallbackName = 'Imported VS Code Theme'
): IdeThemeDefinition {
  const cleaned = stripJsoncCommentsAndTrailingCommas(rawText);
  const parsed = JSON.parse(cleaned) as VsCodeRawTheme;
  const c = parsed.colors ?? {};

  const bgBase = c['editor.background'] || '#12141c';
  const bgPanel = c['sideBar.background'] || c['activityBar.background'] || bgBase;
  const bgElevated = c['editorWidget.background'] || c['dropdown.background'] || bgPanel;
  const bgHover = c['list.hoverBackground'] || c['toolbar.hoverBackground'] || bgElevated;
  const fgPrimary = c['editor.foreground'] || c['foreground'] || '#e5e7eb';
  const fgSecondary = c['sideBar.foreground'] || c['descriptionForeground'] || '#9ca3af';
  const fgMuted = c['editorLineNumber.foreground'] || '#6b7280';
  const accent =
    c['button.background'] || c['focusBorder'] || c['textLink.foreground'] || '#6366f1';

  const monacoRules: IdeThemeDefinition['monacoRules'] = [];
  const scopeMap: Array<{ match: string; monacoToken: string }> = [
    { match: 'comment', monacoToken: 'comment' },
    { match: 'keyword', monacoToken: 'keyword' },
    { match: 'storage', monacoToken: 'keyword' },
    { match: 'string', monacoToken: 'string' },
    { match: 'entity.name.type', monacoToken: 'type' },
    { match: 'support.type', monacoToken: 'type' },
    { match: 'constant.numeric', monacoToken: 'number' },
    { match: 'entity.name.function', monacoToken: 'identifier' },
  ];

  for (const rule of parsed.tokenColors ?? []) {
    const scopes = Array.isArray(rule.scope)
      ? rule.scope
      : typeof rule.scope === 'string'
      ? rule.scope.split(',').map((s) => s.trim())
      : [];
    const fg = stripHash(rule.settings?.foreground);
    if (!fg) continue;

    for (const sc of scopes) {
      for (const mapping of scopeMap) {
        if (sc.includes(mapping.match)) {
          monacoRules.push({
            token: mapping.monacoToken,
            foreground: fg,
            fontStyle: rule.settings?.fontStyle,
          });
        }
      }
    }
  }

  const name = parsed.name?.trim() || fallbackName;
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()
    .toString(36)
    .slice(-4)}`;

  return {
    id,
    name,
    source: 'vscode-json',
    base: parsed.type === 'light' ? 'vs' : 'vs-dark',
    cssVars: {
      '--lg-bg-base': bgBase,
      '--lg-bg-panel': bgPanel,
      '--lg-bg-elevated': bgElevated,
      '--lg-bg-hover': bgHover,
      '--lg-border-subtle': c['panel.border'] || 'rgba(148, 163, 184, 0.16)',
      '--lg-border-strong': c['contrastBorder'] || c['focusBorder'] || 'rgba(148, 163, 184, 0.32)',
      '--lg-text-primary': fgPrimary,
      '--lg-text-secondary': fgSecondary,
      '--lg-text-muted': fgMuted,
      '--lg-accent-primary': accent,
      '--lg-accent-glow': 'rgba(99, 102, 241, 0.25)',
      '--lg-accent-think': accent,
    },
    monacoColors: {
      'editor.background': bgBase,
      'editor.foreground': fgPrimary,
      'editor.lineHighlightBackground': c['editor.lineHighlightBackground'] || bgElevated,
      'editorLineNumber.foreground': fgMuted,
      'editorLineNumber.activeForeground': c['editorLineNumber.activeForeground'] || fgPrimary,
      'editor.selectionBackground': c['editor.selectionBackground'] || '#33415599',
      'editorCursor.foreground': c['editorCursor.foreground'] || accent,
    },
    monacoRules:
      monacoRules.length > 0 ? monacoRules : BUILTIN_THEMES[0].monacoRules,
  };
}
