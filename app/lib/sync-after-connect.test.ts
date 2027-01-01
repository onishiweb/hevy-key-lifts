import { describe, expect, it } from "vitest";
import { shouldSyncAfterConnect } from "./sync-after-connect";

const synced = new Date("2026-12-20T10:00:00Z");

describe("shouldSyncAfterConnect", () => {
  it("syncs a new account", () => {
    expect(shouldSyncAfterConnect(null)).toBe(true);
    expect(shouldSyncAfterConnect({ status: "idle", lastSyncedAt: null })).toBe(true);
  });

  it("syncs after a failed sync, including the reconnect (reauth) error", () => {
    expect(shouldSyncAfterConnect({ status: "error", lastSyncedAt: synced })).toBe(true);
  });

  it("leaves a healthy or in-progress sync alone", () => {
    expect(shouldSyncAfterConnect({ status: "idle", lastSyncedAt: synced })).toBe(false);
    expect(shouldSyncAfterConnect({ status: "running", lastSyncedAt: synced })).toBe(false);
    expect(shouldSyncAfterConnect({ status: "queued", lastSyncedAt: synced })).toBe(false);
  });
});
