import { describe, expect, it } from "vitest";
import { syncStatusFrom } from "./sync-status";

const base = {
  status: "idle" as const,
  lastSyncedAt: null,
  heartbeatAt: null,
  syncedWorkouts: 0,
  totalWorkouts: null,
  error: null,
};
const now = Date.parse("2026-12-20T12:00:00Z");

describe("syncStatusFrom", () => {
  it("reports never-synced users", () => {
    expect(syncStatusFrom(null)).toEqual({ kind: "never" });
    expect(syncStatusFrom(base)).toEqual({ kind: "never" });
  });

  it("reports the last sync", () => {
    expect(syncStatusFrom({ ...base, lastSyncedAt: new Date("2026-12-20T08:00:00Z") })).toEqual({
      kind: "synced",
      lastSyncedAt: "2026-12-20T08:00:00.000Z",
    });
  });

  it("reports progress while queued or running with a live heartbeat", () => {
    expect(syncStatusFrom({ ...base, status: "queued" }, now)).toEqual({ kind: "syncing", synced: 0, total: null });
    const running = { ...base, status: "running" as const, heartbeatAt: new Date(now - 10_000), syncedWorkouts: 120, totalWorkouts: 598 };
    expect(syncStatusFrom(running, now)).toEqual({ kind: "syncing", synced: 120, total: 598 });
  });

  it("flags a running sync whose heartbeat went quiet", () => {
    const running = { ...base, status: "running" as const, heartbeatAt: new Date(now - 5 * 60_000), syncedWorkouts: 120, totalWorkouts: 598 };
    expect(syncStatusFrom(running, now)).toEqual({ kind: "stalled", synced: 120, total: 598 });
    expect(syncStatusFrom({ ...running, heartbeatAt: null }, now).kind).toBe("stalled");
  });

  it("distinguishes reconnect from other errors", () => {
    expect(syncStatusFrom({ ...base, status: "error", error: "reauth" })).toEqual({ kind: "reauth" });
    expect(syncStatusFrom({ ...base, status: "error", error: "Hevy returned 500." })).toEqual({ kind: "error", message: "Hevy returned 500." });
  });
});
