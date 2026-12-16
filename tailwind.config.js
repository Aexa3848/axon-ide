/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        surface: {
          base: 'var(--lg-bg-base)',
          panel: 'var(--lg-bg-panel)',
          elevated: 'var(--lg-bg-elevated)',
          hover: 'var(--lg-bg-hover)',
        },
        border: {
          subtle: 'var(--lg-border-subtle)',
          strong: 'var(--lg-border-strong)',
        },
        ink: {
          primary: 'var(--lg-text-primary)',
          secondary: 'var(--lg-text-secondary)',
          muted: 'var(--lg-text-muted)',
        },
        accent: {
          primary: 'var(--lg-accent-primary)',
          glow: 'var(--lg-accent-glow)',
          success: 'var(--lg-accent-success)',
          warning: 'var(--lg-accent-warning)',
          danger: 'var(--lg-accent-danger)',
          think: 'var(--lg-accent-think)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
