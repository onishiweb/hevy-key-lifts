// Incremental sync against a real (in-process) Postgres with the app's
// migrations, and Hevy's API mocked. Checks that events are applied in the
// right order, the cursor moves on, and a big backlog falls back to a full sync.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { NetlifyDB } from "@netlify/database-dev";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HevyWorkout } from "~/hevy/types";

const MIGRATIONS = fileURLToPath(new URL("../../netlify/database/migrations", import.meta.url));

let pg: NetlifyDB;
let runSync: typeof import("./incremental.server").runSync;
let db: typeof import("~/db/client.server").db;
let schema: typeof import("~/db/schema");
let eq: typeof import("drizzle-orm").eq;
let userId: string;

const workout = (id: string, day: string, kg: number): HevyWorkout =>
  ({
    id,
    title: "Lower",
    routine_id: null,
    description: "",
    start_time: `${day}T07:40:00+00:00`,
    end_time: `${day}T08:40:00+00:00`,
    created_at: `${day}T08:40:00+00:00`,
    updated_at: `${day}T08:40:00+00:00`,
    media: [],
    exercises: [
      {
        index: 0,
        title: "Squat (Barbell)",
        notes: null,
        pinned_notes: [],
        exercise_template_id: "D04AC939",
        superset_id: null,
        sets: [{ index: 0, type: "normal", weight_kg: kg, reps: 1, distance_meters: null, duration_seconds: null, rpe: null, custom_metric: null }],
      },
    ],
  }) as HevyWorkout;

/** Mock Hevy: `routes` maps an API path to its JSON; every request is recorded. */
function mockHevy(routes: Record<string, (url: URL) => unknown>) {
  const calls: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      calls.push(url);
      const route = routes[url.pathname];
      if (!route) return new Response("not mocked", { status: 400 }); // not retried
      return Response.json(route(url));
    }),
  );
  return calls;
}

const since = new Date("2026-12-20T00:00:00Z");

beforeAll(async () => {
  pg = new NetlifyDB({ logger: () => {} });
  process.env.NETLIFY_DB_URL = await pg.start();
  process.env.NETLIFY_DB_DRIVER = "server";
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.HEVY_CLIENT_ID = "test-client";
  process.env.HEVY_CLIENT_SECRET = "test-secret";
  await pg.applyMigrations(MIGRATIONS);
  ({ runSync } = await import("./incremental.server"));
  db = (await import("~/db/client.server")).db;
  schema = await import("~/db/schema");
  ({ eq } = await import("drizzle-orm"));
  const tokens = await import("~/hevy/tokens.server");
  const [user] = await db.insert(schema.users).values({ hevyUserId: "hevy-user-1" }).returning();
  userId = user!.id;
  await tokens.saveTokens(userId, { accessToken: "a", refreshToken: "r", expiresAt: new Date(Date.now() + 3_600_000) });
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  await (db?.$client as { end?: () => Promise<void> } | undefined)?.end?.();
  await pg?.stop();
});

beforeEach(async () => {
  vi.unstubAllGlobals();
  // A user whose full sync finished: two workouts stored, cursor at `since`.
  await db.delete(schema.workouts).where(eq(schema.workouts.userId, userId));
  const { toWorkoutRow, toSetRows } = await import("./mapping");
  const existing = [workout("old-1", "2026-12-10", 100), workout("old-2", "2026-12-12", 110)];
  await db.insert(schema.workouts).values(existing.map((w) => toWorkoutRow(w, userId)));
  await db.insert(schema.sets).values(existing.flatMap((w) => toSetRows(w, userId)));
  await db
    .insert(schema.syncState)
    .values({ userId, status: "queued", lastSyncedAt: since, eventsSince: since })
    .onConflictDoUpdate({
      target: schema.syncState.userId,
      set: { status: "queued", lastSyncedAt: since, eventsSince: since, nextPage: null, error: null },
    });
});

const stored = async () =>
  (await db.select({ id: schema.workouts.id }).from(schema.workouts).where(eq(schema.workouts.userId, userId)))
    .map((w) => w.id)
    .sort();

describe("incremental sync", () => {
  it("adds new workouts, applies edits and deletes, and moves the cursor on", async () => {
    const edited = { ...workout("old-2", "2026-12-12", 115), title: "Lower (edited)" };
    const calls = mockHevy({
      "/v1/workouts/events": () => ({
        page: 1,
        page_count: 1,
        events: [
          { type: "updated", workout: workout("new-1", "2026-12-31", 125) },
          { type: "deleted", id: "old-1" },
          { type: "updated", workout: edited },
          { type: "updated", workout: workout("old-1", "2026-12-10", 100) }, // older than the delete
          { type: "updated", workout: workout("old-2", "2026-12-12", 110) }, // the version before the edit
        ],
      }),
      "/v1/body_measurements": () => ({ page: 1, page_count: 1, body_measurements: [{ date: "2026-12-31", weight_kg: 93.4 }] }),
    });

    const before = Date.now();
    expect(await runSync(userId, "auto", { deadline: Date.now() + 60_000 })).toBe("done");

    // One events request (with the stored cursor) and one bodyweight page: no paging through history.
    expect(calls.map((c) => c.pathname)).toEqual(["/v1/workouts/events", "/v1/body_measurements"]);
    expect(calls[0]!.searchParams.get("since")).toBe(since.toISOString());

    expect(await stored()).toEqual(["new-1", "old-2"]);
    const sets = await db.select().from(schema.sets).where(eq(schema.sets.workoutId, "old-2"));
    expect(sets.map((s) => s.weightKg)).toEqual([115]);
    const [bw] = await db.select().from(schema.bodyweights).where(eq(schema.bodyweights.userId, userId));
    expect(bw?.kg).toBe(93.4);

    const [state] = await db.select().from(schema.syncState).where(eq(schema.syncState.userId, userId));
    expect(state?.status).toBe("idle");
    expect(state?.totalWorkouts).toBe(2);
    // Next run reads from a little before this one started.
    expect(state!.eventsSince!.getTime()).toBeGreaterThan(since.getTime());
    expect(state!.eventsSince!.getTime()).toBeLessThanOrEqual(before);
    expect(state!.lastSyncedAt!.getTime()).toBeGreaterThan(since.getTime());
  });

  it("falls back to a full sync when there are too many changes", async () => {
    const calls = mockHevy({
      "/v1/workouts/events": () => ({ page: 1, page_count: 50, events: [] }),
      "/v1/workouts/count": () => ({ workout_count: 1 }),
      "/v1/workouts": () => ({ page: 1, page_count: 1, workouts: [workout("only", "2026-12-30", 120)] }),
      "/v1/body_measurements": () => ({ page: 1, page_count: 1, body_measurements: [] }),
    });
    expect(await runSync(userId, "auto", { deadline: Date.now() + 60_000 })).toBe("done");
    expect(calls.map((c) => c.pathname)).toContain("/v1/workouts");
    expect(await stored()).toEqual(["only"]); // the full sync pruned the two workouts Hevy no longer has
  });

  it("leaves the cursor alone and reports the error when Hevy fails", async () => {
    mockHevy({});
    expect(await runSync(userId, "auto", { deadline: Date.now() + 60_000 })).toBe("error");
    const [state] = await db.select().from(schema.syncState).where(eq(schema.syncState.userId, userId));
    expect(state?.status).toBe("error");
    expect(state?.eventsSince?.getTime()).toBe(since.getTime());
    expect(await stored()).toEqual(["old-1", "old-2"]);
  });
});
