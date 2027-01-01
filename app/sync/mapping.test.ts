import { describe, expect, it } from "vitest";
import type { HevyWorkout } from "~/hevy/types";
import { canPruneUnseen, isSyncDue, latestEvents, setId, syncKind, toBodyweightRow, toSetRows, toWorkoutRow } from "./mapping";

const workout: HevyWorkout = {
  id: "w1",
  title: "Lower",
  routine_id: null,
  description: "",
  start_time: "2026-12-18T07:40:54+00:00",
  end_time: "2026-12-18T08:36:00+00:00",
  updated_at: "2026-12-18T08:36:19.240Z",
  created_at: "2026-12-18T08:36:19.240Z",
  media: [],
  exercises: [
    {
      index: 0,
      title: "Squat (Barbell)",
      notes: null,
      pinned_notes: [],
      exercise_template_id: "D04AC939",
      superset_id: null,
      sets: [
        { index: 0, type: "warmup", weight_kg: 60, reps: 5, distance_meters: null, duration_seconds: null, rpe: null, custom_metric: null },
        { index: 1, type: "normal", weight_kg: 142.5, reps: 3, distance_meters: null, duration_seconds: null, rpe: 8.5, custom_metric: null },
      ],
    },
    {
      index: 1,
      title: "Treadmill",
      notes: null,
      pinned_notes: [],
      exercise_template_id: "abcd-uuid",
      superset_id: null,
      sets: [
        { index: 0, type: "normal", weight_kg: null, reps: null, distance_meters: 1000, duration_seconds: 300, rpe: null, custom_metric: null },
      ],
    },
  ],
};

describe("toWorkoutRow", () => {
  it("maps fields and parses both timestamp forms", () => {
    const row = toWorkoutRow(workout, "u1");
    expect(row).toMatchObject({
      id: "w1",
      userId: "u1",
      title: "Lower",
      routineId: null,
      startedAt: new Date("2026-12-18T07:40:54Z"),
      endedAt: new Date("2026-12-18T08:36:00Z"),
      updatedAt: new Date("2026-12-18T08:36:19.240Z"),
    });
    expect(row.raw).toBe(workout);
  });

  it("falls back for missing optional timestamps and empty titles", () => {
    const row = toWorkoutRow(
      { ...workout, title: "", end_time: "", updated_at: "not a date" },
      "u1",
    );
    expect(row.title).toBeNull();
    expect(row.endedAt).toBeNull();
    expect(row.updatedAt).toEqual(row.startedAt);
  });

  it("rejects an invalid start_time", () => {
    expect(() => toWorkoutRow({ ...workout, start_time: "nope" }, "u1")).toThrow(/start_time/);
    expect(() => toSetRows({ ...workout, start_time: "" }, "u1")).toThrow(/start_time/);
  });
});

describe("toSetRows", () => {
  it("emits one row per set with deterministic ids", () => {
    const rows = toSetRows(workout, "u1");
    expect(rows.map((r) => r.id)).toEqual(["w1:0:0", "w1:0:1", "w1:1:0"]);
    expect(rows[1]).toEqual({
      id: setId("w1", 0, 1),
      workoutId: "w1",
      userId: "u1",
      exerciseTemplateId: "D04AC939",
      exerciseTitle: "Squat (Barbell)",
      exerciseIndex: 0,
      setIndex: 1,
      setType: "normal",
      weightKg: 142.5,
      reps: 3,
      rpe: 8.5,
      performedAt: new Date("2026-12-18T07:40:54Z"),
    });
    expect(rows[2]).toMatchObject({ weightKg: null, reps: null, rpe: null });
  });

  it("is stable across calls (resync = upsert)", () => {
    expect(toSetRows(workout, "u1")).toEqual(toSetRows(workout, "u1"));
  });
});

describe("toBodyweightRow", () => {
  it("keeps entries with a positive weight", () => {
    expect(toBodyweightRow({ date: "2026-12-20", weight_kg: 93.4 }, "u1")).toEqual({
      userId: "u1",
      date: "2026-12-20",
      kg: 93.4,
      source: "hevy",
    });
  });

  it("drops entries without a usable weight or date", () => {
    expect(toBodyweightRow({ date: "2026-12-20", fat_percent: 15 }, "u1")).toBeNull();
    expect(toBodyweightRow({ date: "2026-12-20", weight_kg: 0 }, "u1")).toBeNull();
    expect(toBodyweightRow({ date: "2026-12-20", weight_kg: null }, "u1")).toBeNull();
    expect(toBodyweightRow({ date: "20/12/2026", weight_kg: 90 }, "u1")).toBeNull();
  });
});

describe("canPruneUnseen", () => {
  it("prunes only when the run saw every workout Hevy reports", () => {
    expect(canPruneUnseen(598, 598)).toBe(true);
    expect(canPruneUnseen(599, 598)).toBe(true); // a workout added mid-run
    // A deletion mid-run can shift pages and hide a real workout: keep everything.
    expect(canPruneUnseen(596, 597)).toBe(false);
    expect(canPruneUnseen(0, 0)).toBe(true); // everything deleted in Hevy
  });
});

describe("syncKind", () => {
  const done = { lastSyncedAt: new Date(), nextPage: null, eventsSince: new Date() };
  it("reads events once a full sync has finished", () => {
    expect(syncKind(done, "auto")).toBe("incremental");
  });
  it("does a full sync when asked, the first time, mid-way, or with no cursor", () => {
    expect(syncKind(done, "full")).toBe("full");
    expect(syncKind(null, "auto")).toBe("full");
    expect(syncKind({ ...done, lastSyncedAt: null }, "auto")).toBe("full");
    expect(syncKind({ ...done, nextPage: 7 }, "auto")).toBe("full");
    expect(syncKind({ ...done, eventsSince: null }, "auto")).toBe("full");
  });
});

describe("isSyncDue", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  const at = (min: number) => new Date(now - min * 60_000);
  it("is due when idle and the last sync is over 15 minutes old", () => {
    expect(isSyncDue({ status: "idle", lastSyncedAt: at(16), nextPage: null }, now)).toBe(true);
    expect(isSyncDue({ status: "idle", lastSyncedAt: at(14), nextPage: null }, now)).toBe(false);
  });
  it("never starts from a running, failed, unfinished or never-synced state", () => {
    expect(isSyncDue({ status: "running", lastSyncedAt: at(60), nextPage: null }, now)).toBe(false);
    expect(isSyncDue({ status: "error", lastSyncedAt: at(60), nextPage: null }, now)).toBe(false);
    expect(isSyncDue({ status: "idle", lastSyncedAt: at(60), nextPage: 3 }, now)).toBe(false);
    expect(isSyncDue({ status: "idle", lastSyncedAt: null, nextPage: null }, now)).toBe(false);
    expect(isSyncDue(null, now)).toBe(false);
  });
});

describe("latestEvents", () => {
  const w = (id: string, title = id) => ({ id, title }) as HevyWorkout;
  it("keeps only the newest event per workout", () => {
    const { save, deleteIds } = latestEvents([
      { type: "deleted", id: "a" }, // newest: a was deleted after it was edited
      { type: "updated", workout: w("b", "b v2") },
      { type: "updated", workout: w("a") },
      { type: "updated", workout: w("b", "b v1") },
      { type: "updated", workout: w("c") },
    ]);
    expect(deleteIds).toEqual(["a"]);
    expect(save.map((x) => x.title)).toEqual(["b v2", "c"]);
  });
});
