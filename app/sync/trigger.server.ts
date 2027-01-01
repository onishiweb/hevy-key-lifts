import { and, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "~/db/client.server";
import { syncState } from "~/db/schema";
import { STALE_AFTER_MS } from "./initial.server";
import { SYNC_ON_VISIT_AFTER_MS, type SyncMode } from "./mapping";
import { createSyncToken, SYNC_FUNCTION_PATH } from "./token.server";

/** POST to the background function. It replies 202 straight away. */
export async function invokeSyncFunction(origin: string, userId: string, mode: SyncMode = "auto") {
  const res = await fetch(new URL(SYNC_FUNCTION_PATH, origin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(createSyncToken(userId, Date.now(), mode)),
  });
  if (!res.ok && res.status !== 202) {
    throw new Error(`Sync function returned ${res.status}`);
  }
}

/** Queue only if `where` matches (atomically), then start the function. */
async function queueAndStart(userId: string, origin: string, mode: SyncMode, where: ReturnType<typeof and>) {
  const [queued] = await db
    .update(syncState)
    // The heartbeat lets a queued sync that never gets picked up show as stalled (with Resume).
    .set({ status: "queued", error: null, heartbeatAt: sql`now()` })
    .where(and(eq(syncState.userId, userId), where))
    .returning({ userId: syncState.userId });
  if (!queued) return false;

  try {
    await invokeSyncFunction(origin, userId, mode);
  } catch (error) {
    console.error(`Could not start sync for ${userId}: ${String(error)}`);
    await db
      .update(syncState)
      .set({ status: "error", error: "Couldn't start the sync. Try again." })
      .where(eq(syncState.userId, userId));
    return false;
  }
  return true;
}

/**
 * Start a sync: "auto" picks incremental when it can, "full" re-reads the whole
 * history. Returns false if a sync is already running.
 */
export async function enqueueSync(userId: string, origin: string, mode: SyncMode = "auto"): Promise<boolean> {
  await db.insert(syncState).values({ userId }).onConflictDoNothing();
  return queueAndStart(
    userId,
    origin,
    mode,
    or(
      inArray(syncState.status, ["idle", "error", "queued"]),
      isNull(syncState.heartbeatAt),
      lt(syncState.heartbeatAt, sql`now() - make_interval(secs => ${STALE_AFTER_MS / 1000})`),
    ),
  );
}

/**
 * Opening the app: check Hevy for changes if the last sync finished over 15
 * minutes ago. The conditions are re-checked in the update, so two tabs
 * loading at once start one sync.
 */
export function syncOnVisit(userId: string, origin: string) {
  return queueAndStart(
    userId,
    origin,
    "auto",
    and(
      eq(syncState.status, "idle"),
      isNull(syncState.nextPage),
      lt(syncState.lastSyncedAt, sql`now() - make_interval(secs => ${SYNC_ON_VISIT_AFTER_MS / 1000})`),
    ),
  );
}

/** Users the scheduled job should refresh: idle or failed (not reauth), last synced before `olderThanMs`. */
export async function usersDueForScheduledSync(olderThanMs: number) {
  const rows = await db
    .select({ userId: syncState.userId })
    .from(syncState)
    .where(
      and(
        or(eq(syncState.status, "idle"), and(eq(syncState.status, "error"), ne(syncState.error, "reauth"))),
        lt(syncState.lastSyncedAt, sql`now() - make_interval(secs => ${olderThanMs / 1000})`),
      ),
    );
  return rows.map((r) => r.userId);
}
