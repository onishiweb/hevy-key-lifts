/** Sync status as the app bar and sync page show it. Pure, so it's testable. */
export type SyncStatus =
  | { kind: "never" }
  | { kind: "syncing"; synced: number; total: number | null }
  | { kind: "synced"; lastSyncedAt: string }
  | { kind: "stalled"; synced: number; total: number | null }
  | { kind: "error"; message: string | null }
  | { kind: "reauth" };

export const STALE_AFTER_MS = 2 * 60_000;

type StateForStatus = {
  status: "idle" | "queued" | "running" | "error";
  lastSyncedAt: Date | null;
  heartbeatAt: Date | null;
  syncedWorkouts: number;
  totalWorkouts: number | null;
  error: string | null;
  /** Set while a full sync pages through history; null for an incremental run. */
  nextPage?: number | null;
};

/**
 * A queued or running sync whose heartbeat went quiet: the background run died,
 * or never started. Queuing and every step of a run write the heartbeat, so a
 * sync that stays queued without being picked up goes stale too.
 */
export function isStale(state: Pick<StateForStatus, "status" | "heartbeatAt">, now = Date.now()): boolean {
  if (state.status !== "queued" && state.status !== "running") return false;
  return !state.heartbeatAt || now - state.heartbeatAt.getTime() > STALE_AFTER_MS;
}

export function syncStatusFrom(
  state: StateForStatus | null,
  now = Date.now(),
): SyncStatus {
  if (!state) return { kind: "never" };
  if (state.status === "error") {
    return state.error === "reauth" ? { kind: "reauth" } : { kind: "error", message: state.error };
  }
  if (state.status === "queued" || state.status === "running") {
    return isStale(state, now)
      ? { kind: "stalled", synced: state.syncedWorkouts, total: state.totalWorkouts }
      : state.nextPage === null
        ? { kind: "syncing", synced: 0, total: null } // incremental: no progress count to show
        : { kind: "syncing", synced: state.syncedWorkouts, total: state.totalWorkouts };
  }
  return state.lastSyncedAt ? { kind: "synced", lastSyncedAt: state.lastSyncedAt.toISOString() } : { kind: "never" };
}
