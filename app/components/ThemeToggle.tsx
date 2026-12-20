import { useEffect, useState } from "react";
import { useFetcher, useLocation, useRouteLoaderData } from "react-router";
import { effectiveTheme, type Theme } from "~/lib/theme";
import type { loader as rootLoader } from "~/root";
import styles from "./ThemeToggle.module.css";

/** Apply a theme to the page now (the cookie, saved in the background, keeps it on reload). */
export function applyTheme(theme: Theme) {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/**
 * Header button that flips between light and dark. Which icon and label show
 * is decided by CSS (same selectors as the tokens), so it's right on first
 * paint even when following the system.
 */
export function ThemeToggle() {
  const theme = useRouteLoaderData<typeof rootLoader>("root")?.theme ?? "system";
  const fetcher = useFetcher();
  const location = useLocation();
  // Without JS the form posts the opposite of the saved choice ("dark" when following the system).
  const fallbackNext = theme === "dark" ? "light" : "dark";
  // Toggle-button state for assistive tech: is the dark theme showing? Unknown
  // on the server when following the system, so resolved after mount.
  const [isDark, setIsDark] = useState<boolean | undefined>(theme === "system" ? undefined : theme === "dark");
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      const current = (document.documentElement.dataset.theme as Theme | undefined) ?? "system";
      setIsDark(effectiveTheme(current, media.matches) === "dark");
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [theme]);

  return (
    <fetcher.Form
      method="post"
      action="/theme"
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        const current = (document.documentElement.dataset.theme as Theme | undefined) ?? theme;
        const next = effectiveTheme(current, prefersDark) === "dark" ? "light" : "dark";
        applyTheme(next);
        setIsDark(next === "dark");
        fetcher.submit({ theme: next, js: "1" }, { method: "post", action: "/theme" });
      }}
    >
      <input type="hidden" name="theme" value={fallbackNext} />
      <input type="hidden" name="redirectTo" value={location.pathname + location.search} />
      <button type="submit" className={styles.button} aria-pressed={isDark} title="Dark theme">
        <svg className={styles.moon} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
        <svg className={styles.sun} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
          <path
            d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <span className={styles.visuallyHidden}>Dark theme</span>
      </button>
    </fetcher.Form>
  );
}
