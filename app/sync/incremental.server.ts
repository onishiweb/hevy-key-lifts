import { and, count, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db/client.server";
import { syncState, workouts } from "~/db/schema";
import { hevyGet } from "~/hevy/client.server";
import type { HevyWorkoutEvent, HevyWorkoutEventsPage } from "~/hevy/types";
import {
  EVENTS_OVERLAP_MS,
  failSync,
  heartbeat,
  leaseFree,
  REQUEST_GAP_MS,
  runInitialSync,
  saveWorkouts,
  sleep,
  syncBodyweights,
  withRetry,
  type SyncOutcome,
} from "./initial.server";
import { latestEvents, syncKind, type SyncMode } from "./mapping";

// Incremental sync: apply what changed in Hevy since the last run, from
// /v1/workouts/events (new and edited workouts arrive as "updated", removed
// ones as "deleted"). Usually one request. Uses the same lease as a full sync.

/** More changes than this (10 per page) and a full sync is simpler and as fast. */
const MAX_EVENT_PAGES = 20;

/** Run the right kind of sync for this user. Called by the background function. */
export async function runSync(
  userId: string,
  mode: SyncMode,
  { deadline }: { deadline: number },
): Promise<SyncOutcome> {
  const [state] = await db.select().from(syncState).where(eq(syncState.userId, userId));
  if (syncKind(state ?? null, mode) === "incremental") {
    const outcome = await runIncrementalSync(userId, state!.eventsSince!);
    if (outcome !== "full") return outcome;
    console.log(`Incremental sync for ${userId}: too many changes, running a full sync`);
  }
  return runInitialSync(userId, { deadline });
}

async function runIncrementalSync(userId: string, since: Date): Promise<SyncOutcome | "full"> {
  const [claimed] = await db
    .update(syncState)
    .set({ status: "running", error: null, heartbeatAt: sql`now()` })
    .where(leaseFree(userId))
    .returning({ userId: syncState.userId });
  if (!claimed) return "skipped";

  // The next run reads from just before this one started, so nothing saved
  // in Hevy while we read is missed (re-reading an event is harmless).
  const nextSince = new Date(Date.now() - EVENTS_OVERLAP_MS);
  try {
    const events: HevyWorkoutEvent[] = [];
    for (let page = 1; ; page++) {
      const data = await withRetry(() =>
        hevyGet<HevyWorkoutEventsPage>(userId, "/v1/workouts/events", {
          page,
          pageSize: 10,
          since: since.toISOString(),
        }),
      );
      if (data.page_count > MAX_EVENT_PAGES) {
        // Hand the lease back; the full sync claims it straight away.
        await db.update(syncState).set({ status: "queued" }).where(eq(syncState.userId, userId));
        return "full";
      }
      events.push(...data.events);
      await heartbeat(userId);
      if (page >= data.page_count || data.events.length === 0) break;
      await sleep(REQUEST_GAP_MS);
    }

    const { save, deleteIds } = latestEvents(events);
    await saveWorkouts(userId, save);
    if (deleteIds.length) {
      // Sets go with them (on delete cascade).
      await db.delete(workouts).where(and(eq(workouts.userId, userId), inArray(workouts.id, deleteIds)));
    }
    await syncBodyweights(userId, 1);

    const [stored] = await db.select({ n: count() }).from(workouts).where(eq(workouts.userId, userId));
    await db
      .update(syncState)
      .set({
        status: "idle",
        lastSyncedAt: sql`now()`,
        eventsSince: nextSince,
        totalWorkouts: stored?.n ?? 0,
        syncedWorkouts: stored?.n ?? 0,
        heartbeatAt: null,
        error: null,
      })
      .where(eq(syncState.userId, userId));
    if (save.length || deleteIds.length) {
      console.log(`Incremental sync for ${userId}: ${save.length} saved, ${deleteIds.length} deleted`);
    }
    return "done";
  } catch (error) {
    return failSync(userId, "Incremental", error);
  }
}
