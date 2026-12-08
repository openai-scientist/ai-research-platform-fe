import type { CSSProperties } from "react";

/** Points affectUI's color variables at the app's theme tokens, so its pieces follow light/dark and every preset. */
export const affectTheme = {
  "--aui-surface": "var(--card)",
  "--aui-subtle": "var(--muted)",
  "--aui-border": "var(--border)",
  "--aui-ink": "var(--foreground)",
  "--aui-muted": "var(--muted-foreground)",
  "--aui-focus": "var(--ring)",
  "--aui-primary": "var(--primary)",
  "--aui-on-primary": "var(--primary-foreground)",
  "--aui-radius": "var(--radius)",
} as CSSProperties;
