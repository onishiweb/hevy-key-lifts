/**
 * After a successful Hevy connect, should we start a sync? Yes for a new
 * account (never synced), and after a failed sync, including the "reauth"
 * error that asked the user to reconnect. Otherwise that error stays, the app
 * keeps saying "Reconnect Hevy", and reconnecting never clears it.
 * The sync resumes from where the failed run stopped.
 */
export function shouldSyncAfterConnect(
  state: { status: "idle" | "queued" | "running" | "error"; lastSyncedAt: Date | null } | null,
): boolean {
  return !state?.lastSyncedAt || state.status === "error";
}
