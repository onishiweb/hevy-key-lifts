import { and, count, eq, gte, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { db } from "~/db/client.server";
import { bodyweights, sets, syncState, workouts } from "~/db/schema";
import { HevyApiError, hevyGet } from "~/hevy/client.server";
import { HevyReauthRequired } from "~/hevy/tokens.server";
import { STALE_AFTER_MS } from "~/lib/sync-status";
import type {
  HevyBodyMeasurementsPage,
  HevyWorkout,
  HevyWorkoutsPage,
} from "~/hevy/types";
import { canPruneUnseen, toBodyweightRow, toSetRows, toWorkoutRow } from "./mapping";

// Initial (full) sync of a user's Hevy history. Runs inside a Netlify
// Background Function (15 min limit). It's resumable via sync_state.next_page,
// and a heartbeat lease stops two runs syncing the same user at once.

const PAGE_SIZE = 10; // Hevy max for /v1/workouts and /v1/body_measurements
/** Pause between requests. The 1,000 req / 5 min limit is per IP, shared by all users. */
export const REQUEST_GAP_MS = 350;
/** A running sync whose heartbeat is older than this is considered dead. */
export { STALE_AFTER_MS };
/** How far back to start the events cursor, to cover clock skew and in-flight saves. */
export const EVENTS_OVERLAP_MS = 5 * 60_000;

export type SyncOutcome = "done" | "continue" | "skipped" | "error";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry rate limits and transient Hevy errors with backoff. */
export async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [2_000, 10_000, 30_000, 60_000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const retryable =
        error instanceof HevyApiError &&
        (error.status === 429 || error.status >= 500);
      if (!retryable || attempt >= delays.length) throw error;
      const wait = error.status === 429 ? Math.max(delays[attempt]!, 30_000) : delays[attempt]!;
      console.warn(`Hevy ${error.status} on ${error.path}; retrying in ${wait / 1000}s`);
      await sleep(wait);
    }
  }
}

/**
 * Take the per-user sync lease. Starts a fresh run, or resumes one that
 * stopped part-way (next_page set). Returns null if another live run holds it.
 */
/** The user's sync row, if no live run holds it. Shared by full and incremental runs. */
export function leaseFree(userId: string) {
  return and(
    eq(syncState.userId, userId),
    or(
      inArray(syncState.status, ["idle", "queued", "error"]),
      isNull(syncState.heartbeatAt),
      lt(syncState.heartbeatAt, sql`now() - make_interval(secs => ${STALE_AFTER_MS / 1000})`),
    ),
  );
}

async function claim(userId: string) {
  const [row] = await db
    .update(syncState)
    .set({
      status: "running",
      error: null,
      heartbeatAt: sql`now()`,
      // Fresh run: reset progress. Resumed run (next_page set): keep it.
      nextPage: sql`coalesce(${syncState.nextPage}, 1)`,
      syncedWorkouts: sql`case when ${syncState.nextPage} is null then 0 else ${syncState.syncedWorkouts} end`,
      startedAt: sql`case when ${syncState.nextPage} is null then now() else ${syncState.startedAt} end`,
      eventsSince: sql`case when ${syncState.nextPage} is null
        then now() - make_interval(secs => ${EVENTS_OVERLAP_MS / 1000})
        else ${syncState.eventsSince} end`,
    })
    .where(leaseFree(userId))
    .returning();
  return row ?? null;
}

export async function saveWorkouts(userId: string, page: HevyWorkout[]) {
  if (page.length === 0) return;
  const workoutRows = page.map((w) => toWorkoutRow(w, userId));
  const setRows = page.flatMap((w) => toSetRows(w, userId));
  const ids = workoutRows.map((w) => w.id);

  await db
    .insert(workouts)
    .values(workoutRows)
    .onConflictDoUpdate({
      target: workouts.id,
      set: {
        startedAt: sql.raw(`excluded."started_at"`),
        endedAt: sql.raw(`excluded."ended_at"`),
        title: sql.raw(`excluded."title"`),
        routineId: sql.raw(`excluded."routine_id"`),
        updatedAt: sql.raw(`excluded."updated_at"`),
        raw: sql.raw(`excluded."raw"`),
        syncedAt: sql`now()`,
      },
      // Never let one user's sync touch another user's row.
      setWhere: eq(workouts.userId, userId),
    });

  if (setRows.length > 0) {
    await db
      .insert(sets)
      .values(setRows)
      .onConflictDoUpdate({
        target: sets.id,
        set: {
          exerciseTemplateId: sql.raw(`excluded."exercise_template_id"`),
          exerciseTitle: sql.raw(`excluded."exercise_title"`),
          setType: sql.raw(`excluded."set_type"`),
          weightKg: sql.raw(`excluded."weight_kg"`),
          reps: sql.raw(`excluded."reps"`),
          rpe: sql.raw(`excluded."rpe"`),
          performedAt: sql.raw(`excluded."performed_at"`),
        },
        setWhere: eq(sets.userId, userId),
      });
  }

  // Drop sets that no longer exist in Hevy (edited workouts).
  const keep = setRows.map((s) => s.id);
  await db
    .delete(sets)
    .where(
      and(
        eq(sets.userId, userId),
        inArray(sets.workoutId, ids),
        keep.length ? notInArray(sets.id, keep) : undefined,
      ),
    );
}

/** Bodyweights, newest first. An incremental sync only needs the first page. */
export async function syncBodyweights(userId: string, maxPages = Infinity) {
  for (let page = 1; page <= maxPages; page++) {
    const data = await withRetry(() =>
      hevyGet<HevyBodyMeasurementsPage>(userId, "/v1/body_measurements", {
        page,
        pageSize: PAGE_SIZE,
      }),
    );
    const rows = data.body_measurements
      .map((m) => toBodyweightRow(m, userId))
      .filter((r) => r !== null);
    if (rows.length) {
      await db
        .insert(bodyweights)
        .values(rows)
        .onConflictDoUpdate({
          target: [bodyweights.userId, bodyweights.date],
          set: { kg: sql.raw(`excluded."kg"`), source: sql.raw(`excluded."source"`) },
          // Manual entries win over Hevy's.
          setWhere: eq(bodyweights.source, "hevy"),
        });
    }
    if (page >= data.page_count || data.body_measurements.length === 0) return;
    await sleep(REQUEST_GAP_MS);
  }
}

/** Delete this user's workouts (and, by cascade, sets) that the run since `since` didn't see. */
async function pruneUnseenWorkouts(userId: string, since: Date, hevyTotal: number) {
  const [seen] = await db
    .select({ n: count() })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), gte(workouts.syncedAt, since)));
  if (!canPruneUnseen(seen?.n ?? 0, hevyTotal)) {
    console.warn(`Sync for ${userId}: saw ${seen?.n} of ${hevyTotal} workouts; not pruning this run`);
    return;
  }
  const removed = await db
    .delete(workouts)
    .where(and(eq(workouts.userId, userId), lt(workouts.syncedAt, since)))
    .returning({ id: workouts.id });
  if (removed.length) console.log(`Sync for ${userId}: removed ${removed.length} workouts deleted in Hevy`);
}

export function heartbeat(userId: string, patch: Partial<typeof syncState.$inferInsert> = {}) {
  return db
    .update(syncState)
    .set({ ...patch, heartbeatAt: sql`now()` })
    .where(eq(syncState.userId, userId));
}

/**
 * Run (or resume) the initial sync until done or `deadline` (epoch ms).
 * "continue" means: out of time, re-invoke to resume from next_page.
 */
export async function runInitialSync(
  userId: string,
  { deadline }: { deadline: number },
): Promise<SyncOutcome> {
  const state = await claim(userId);
  if (!state) return "skipped";

  try {
    const { workout_count: total } = await withRetry(() =>
      hevyGet<{ workout_count: number }>(userId, "/v1/workouts/count"),
    );
    await heartbeat(userId, { totalWorkouts: total });

    let page = state.nextPage ?? 1;
    let synced = state.syncedWorkouts;
    // Pages are newest-first, so a workout deleted mid-sync shifts later pages
    // and can hide one row. Do a second full pass if the totals disagree.
    for (let pass = 1; pass <= 2; pass++) {
      for (;;) {
        if (Date.now() > deadline) {
          await heartbeat(userId, { nextPage: page, syncedWorkouts: synced, status: "queued" });
          return "continue";
        }
        const data = await withRetry(() =>
          hevyGet<HevyWorkoutsPage>(userId, "/v1/workouts", { page, pageSize: PAGE_SIZE }),
        );
        await saveWorkouts(userId, data.workouts);
        synced = Math.min(total, synced + data.workouts.length);
        page += 1;
        await heartbeat(userId, { nextPage: page, syncedWorkouts: synced });
        if (data.workouts.length === 0 || page > data.page_count) break;
        await sleep(REQUEST_GAP_MS);
      }

      const [stored] = await db
        .select({ n: count() })
        .from(workouts)
        .where(eq(workouts.userId, userId));
      if ((stored?.n ?? 0) >= total || pass === 2) {
        if ((stored?.n ?? 0) < total) {
          console.warn(`Sync for ${userId}: stored ${stored?.n} of ${total} workouts after reconcile pass`);
        }
        break;
      }
      page = 1;
    }

    // Workouts deleted in Hevy since the last sync weren't seen by this run.
    if (state.startedAt) await pruneUnseenWorkouts(userId, state.startedAt, total);

    await syncBodyweights(userId);

    await db
      .update(syncState)
      .set({
        status: "idle",
        lastSyncedAt: sql`now()`,
        nextPage: null,
        syncedWorkouts: total,
        heartbeatAt: null,
        error: null,
      })
      .where(eq(syncState.userId, userId));
    return "done";
  } catch (error) {
    // Keeps next_page, so a retry resumes where this run stopped.
    return failSync(userId, "Full", error);
  }
}

/** Record a failed run so the app shows it (and "reauth" asks to reconnect). */
export async function failSync(userId: string, kind: string, error: unknown): Promise<"error"> {
  const message =
    error instanceof HevyReauthRequired
      ? "reauth"
      : error instanceof HevyApiError
        ? `Hevy returned ${error.status}. Try again in a few minutes.`
        : "Sync failed unexpectedly. Try again.";
  console.error(`${kind} sync failed for ${userId}: ${String(error)}`);
  await db
    .update(syncState)
    .set({ status: "error", error: message, heartbeatAt: null })
    .where(eq(syncState.userId, userId));
  return "error";
}
