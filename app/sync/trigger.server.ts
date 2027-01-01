import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "~/db/client.server";
import { syncState } from "~/db/schema";
import { STALE_AFTER_MS } from "./initial.server";
import { createSyncToken, SYNC_FUNCTION_PATH } from "./token.server";

/** POST to the background function. It replies 202 straight away. */
export async function invokeSyncFunction(origin: string, userId: string) {
  const res = await fetch(new URL(SYNC_FUNCTION_PATH, origin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(createSyncToken(userId)),
  });
  if (!res.ok && res.status !== 202) {
    throw new Error(`Sync function returned ${res.status}`);
  }
}

/**
 * Mark the user's sync as queued (unless a live run holds it) and kick off the
 * background function. Returns false if a sync is already running.
 */
export async function enqueueInitialSync(userId: string, origin: string): Promise<boolean> {
  await db.insert(syncState).values({ userId }).onConflictDoNothing();
  const [queued] = await db
    .update(syncState)
    // The heartbeat lets a queued sync that never gets picked up show as stalled (with Resume).
    .set({ status: "queued", error: null, heartbeatAt: sql`now()` })
    .where(
      and(
        eq(syncState.userId, userId),
        or(
          inArray(syncState.status, ["idle", "error", "queued"]),
          isNull(syncState.heartbeatAt),
          lt(syncState.heartbeatAt, sql`now() - make_interval(secs => ${STALE_AFTER_MS / 1000})`),
        ),
      ),
    )
    .returning({ userId: syncState.userId });
  if (!queued) return false;

  try {
    await invokeSyncFunction(origin, userId);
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
