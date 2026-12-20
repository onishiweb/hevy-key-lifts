export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_COOKIE = "theme";
const ONE_YEAR = 60 * 60 * 24 * 365;

export function isTheme(v: unknown): v is Theme {
  return typeof v === "string" && (THEMES as readonly string[]).includes(v);
}

/** Read the theme from a Cookie header. Unknown or missing → "system". */
export function themeFromCookie(header: string | null): Theme {
  const match = header?.match(/(?:^|;\s*)theme=([^;]+)/);
  const value = match ? decodeURIComponent(match[1]!) : null;
  return isTheme(value) ? value : "system";
}

export function themeCookie(theme: Theme): string {
  return `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
}

/** Light/dark actually shown, given the choice and whether the system prefers dark. */
export function effectiveTheme(theme: Theme, systemPrefersDark: boolean): "light" | "dark" {
  return theme === "system" ? (systemPrefersDark ? "dark" : "light") : theme;
}
