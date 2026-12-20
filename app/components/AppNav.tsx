import { useEffect, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { formatDate } from "~/lib/format";
import type { SyncStatus } from "~/lib/sync-status";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./AppNav.module.css";

const LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/lift/squat", label: "Squat" },
  { to: "/lift/bench", label: "Bench" },
  { to: "/lift/deadlift", label: "Deadlift" },
  { to: "/blocks", label: "Blocks" },
  { to: "/settings", label: "Settings" },
] as const;

function statusView(s: SyncStatus): { tone: "ok" | "busy" | "warn" | "idle"; text: string; title: string } {
  switch (s.kind) {
    case "synced":
      return { tone: "ok", text: `Synced ${formatDate(s.lastSyncedAt.slice(0, 10))}`, title: "Your Hevy history is up to date as of this sync" };
    case "syncing":
      return {
        tone: "busy",
        text: s.total ? `Syncing ${s.synced}/${s.total}` : "Syncing…",
        title: "Importing your Hevy workouts",
      };
    case "stalled":
      return { tone: "warn", text: "Sync stalled", title: "The sync stopped responding. Open to resume." };
    case "error":
      return { tone: "warn", text: "Sync failed", title: s.message ?? "The last sync failed. Open to retry." };
    case "reauth":
      return { tone: "warn", text: "Reconnect Hevy", title: "Your Hevy connection expired" };
    case "never":
      return { tone: "idle", text: "Not synced", title: "Import your Hevy history" };
  }
}

export function AppNav({ status }: { status: SyncStatus }) {
  const view = statusView(status);
  const navRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // On narrow screens the buttons scroll sideways: keep the current page's in view.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const left = active.offsetLeft - nav.offsetLeft;
    if (left < nav.scrollLeft || left + active.offsetWidth > nav.scrollLeft + nav.clientWidth) {
      nav.scrollLeft = left - (nav.clientWidth - active.offsetWidth) / 2;
    }
  }, [pathname]);

  return (
    <header className={styles.bar}>
      <div className={styles.inner}>
        <Link to="/dashboard" className={styles.brand}>
          <Logo height={24} />
          <span>Key Lifts</span>
        </Link>

        <nav className={styles.nav} aria-label="Main" ref={navRef}>
          <ul>
            {LINKS.map((l) => (
              <li key={l.to}>
                <NavLink to={l.to} className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ""}`} end={l.to === "/dashboard"}>
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className={styles.end}>
          <Link to="/sync" className={`${styles.status} ${styles[view.tone]}`} title={view.title}>
            <span className={styles.dot} aria-hidden="true" />
            <span>{view.text}</span>
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
