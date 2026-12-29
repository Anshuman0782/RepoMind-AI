import type { Config } from "tailwindcss";

/**
 * Theme colors live in CSS variables (see app/globals.css) so light and dark
 * themes can swap them. Wrapping each variable in color-mix() lets opacity
 * modifiers such as `bg-accent/10` or `border-line/50` work as well.
 */
function themeColor(variable: string) {
  return `color-mix(in srgb, var(${variable}) calc(<alpha-value> * 100%), transparent)`;
}

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: themeColor("--color-ink"),
        panel: themeColor("--color-panel"),
        line: themeColor("--color-line"),
        "line-strong": themeColor("--color-line-strong"),
        accent: themeColor("--color-accent"),
        "accent-light": themeColor("--color-accent-light"),
        "accent-text": themeColor("--color-accent-text"),
        "accent-dim": "var(--color-accent-dim)",
        "emerald-dim": "var(--color-emerald-dim)",
        "amber-dim": "var(--color-amber-dim)",
        "rose-dim": "var(--color-rose-dim)",
        surface2: themeColor("--color-surface-2"),
        surface3: themeColor("--color-surface-3"),
        textPrimary: themeColor("--color-text-primary"),
        textSecondary: themeColor("--color-text-secondary"),
        textMuted: themeColor("--color-text-muted"),
        brand: {
          bg: themeColor("--color-brand-bg"),
          card: themeColor("--color-brand-card"),
          sidebar: themeColor("--color-brand-sidebar"),
          accent: themeColor("--color-brand-accent"),
          accentLight: themeColor("--color-brand-accent-light"),
          border: themeColor("--color-brand-border"),
          glow: "var(--color-brand-glow)",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
