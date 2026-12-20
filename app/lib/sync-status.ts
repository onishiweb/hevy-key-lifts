/** Sync status as the app bar and sync page show it. Pure, so it's testable. */
export type SyncStatus =
  | { kind: "never" }
  | { kind: "syncing"; synced: number; total: number | null }
  | { kind: "synced"; lastSyncedAt: string }
  | { kind: "stalled"; synced: number; total: number | null }
  | { kind: "error"; message: string | null }
  | { kind: "reauth" };

export const STALE_AFTER_MS = 2 * 60_000;

export function syncStatusFrom(
  state: {
    status: "idle" | "queued" | "running" | "error";
    lastSyncedAt: Date | null;
    heartbeatAt: Date | null;
    syncedWorkouts: number;
    totalWorkouts: number | null;
    error: string | null;
  } | null,
  now = Date.now(),
): SyncStatus {
  if (!state) return { kind: "never" };
  if (state.status === "error") {
    return state.error === "reauth" ? { kind: "reauth" } : { kind: "error", message: state.error };
  }
  if (state.status === "queued") return { kind: "syncing", synced: state.syncedWorkouts, total: state.totalWorkouts };
  if (state.status === "running") {
    const stale = !state.heartbeatAt || now - state.heartbeatAt.getTime() > STALE_AFTER_MS;
    return stale
      ? { kind: "stalled", synced: state.syncedWorkouts, total: state.totalWorkouts }
      : { kind: "syncing", synced: state.syncedWorkouts, total: state.totalWorkouts };
  }
  return state.lastSyncedAt ? { kind: "synced", lastSyncedAt: state.lastSyncedAt.toISOString() } : { kind: "never" };
}
