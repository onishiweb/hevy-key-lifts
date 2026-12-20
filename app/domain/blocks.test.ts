import { describe, expect, it } from "vitest";
import { powerlifting } from "~/disciplines/powerlifting";
import { blockEnds, blockStats, decodeReason, encodeReason, isHardSet, suggestBlocks, type TrainingDay } from "./blocks";
import { dailyBests } from "./history";
import type { LoggedSet } from "./types";

/** Training days every `step` days from `from`, `count` times, using `routines`. */
function run(from: string, count: number, step: number, routines: (string | null)[]): TrainingDay[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(start + i * step * 86_400_000).toISOString().slice(0, 10),
    routineIds: [routines[i % routines.length]!],
  }));
}

describe("suggestBlocks", () => {
  it("returns nothing for no training", () => {
    expect(suggestBlocks([])).toEqual([]);
  });

  it("splits after 7+ rest days, not 6", () => {
    const days = [...run("2026-01-01", 6, 2, [null]), ...run("2026-01-18", 6, 2, [null]), ...run("2026-02-05", 6, 2, [null])];
    // 2026-01-11 → 01-18: 6 rest days (no split); 01-28 → 02-05: 7 rest days (split)
    expect(suggestBlocks(days).map((b) => [b.startDate, b.endDate, b.reason, b.sessions])).toEqual([
      ["2026-01-01", "2026-02-04", { kind: "first" }, 12],
      ["2026-02-05", null, { kind: "gap", restDays: 7 }, 6],
    ]);
  });

  it("splits on a program switch, but not for a one-off stray routine", () => {
    const days = [
      ...run("2026-01-01", 20, 2, ["A1", "A2"]), // program A to 2026-02-08
      ...run("2026-02-10", 20, 2, ["B1", "B2"]), // program B
    ];
    days.push({ date: "2026-03-01", routineIds: ["A1"] }); // stray old workout mid-B
    const blocks = suggestBlocks(days);
    expect(blocks.map((b) => [b.startDate, b.reason.kind])).toEqual([
      ["2026-01-01", "first"],
      ["2026-02-10", "routines"],
    ]);
  });

  it("ignores routine changes in the first two weeks of a block, and workouts without routines", () => {
    const days = [...run("2026-01-01", 4, 2, ["A"]), ...run("2026-01-09", 10, 2, ["B"])];
    expect(suggestBlocks(days)).toHaveLength(1);
    const noRoutines = run("2026-01-01", 30, 2, [null]);
    expect(suggestBlocks(noRoutines)).toHaveLength(1);
  });

  it("merges comeback fragments (< 4 sessions) into the next block", () => {
    const days = [
      ...run("2026-01-01", 10, 2, [null]),
      ...run("2026-02-15", 2, 2, [null]), // 2 sessions after a break, then another break
      ...run("2026-03-10", 10, 2, [null]),
    ];
    const blocks = suggestBlocks(days);
    expect(blocks.map((b) => [b.startDate, b.reason, b.sessions])).toEqual([
      ["2026-01-01", { kind: "first" }, 10],
      ["2026-02-15", { kind: "gap", restDays: 26 }, 12],
    ]);
  });

  it("keeps a small last block (it's still in progress)", () => {
    const days = [...run("2026-01-01", 10, 2, [null]), ...run("2026-02-15", 2, 2, [null])];
    expect(suggestBlocks(days).at(-1)).toMatchObject({ startDate: "2026-02-15", endDate: null, sessions: 2 });
  });
});

describe("reasons and ends", () => {
  it("round-trips reasons", () => {
    for (const r of [{ kind: "first" }, { kind: "routines" }, { kind: "gap", restDays: 9 }] as const) {
      expect(decodeReason(encodeReason(r))).toEqual(r);
    }
    expect(decodeReason(null)).toBeNull();
    expect(decodeReason("nonsense")).toBeNull();
  });

  it("derives each end from the next start", () => {
    expect(blockEnds([{ startDate: "2026-03-01" }, { startDate: "2026-01-01" }])).toEqual([
      { startDate: "2026-01-01", endDate: "2026-02-28" },
      { startDate: "2026-03-01", endDate: null },
    ]);
  });
});

describe("isHardSet", () => {
  it("uses RPE when logged", () => {
    expect(isHardSet({ weightKg: 100, reps: 5, rpe: 7 }, 200)).toBe(true);
    expect(isHardSet({ weightKg: 100, reps: 5, rpe: 6.5 }, 100)).toBe(false);
  });

  it("estimates reps in reserve from the current max otherwise", () => {
    // max 150: 120 × 5 → max reps ≈ 7.5, RIR ≈ 2.5 → hard
    expect(isHardSet({ weightKg: 120, reps: 5, rpe: null }, 150)).toBe(true);
    // 90 × 5 at 60% → max reps ≈ 20, RIR ≈ 15 → not hard
    expect(isHardSet({ weightKg: 90, reps: 5, rpe: null }, 150)).toBe(false);
    // a top single is hard
    expect(isHardSet({ weightKg: 150, reps: 1, rpe: null }, 150)).toBe(true);
  });

  it("doesn't judge without a max, over 10 reps, or without weight", () => {
    expect(isHardSet({ weightKg: 100, reps: 5, rpe: null }, null)).toBe(false);
    expect(isHardSet({ weightKg: 100, reps: 12, rpe: null }, 120)).toBe(false);
    expect(isHardSet({ weightKg: 0, reps: 5, rpe: null }, 120)).toBe(false);
  });
});

describe("blockStats", () => {
  const at = (d: string) => new Date(`${d}T08:00:00Z`);
  const set = (d: string, weightKg: number | null, reps: number | null, over: Partial<LoggedSet> = {}): LoggedSet => ({
    performedAt: at(d),
    exerciseTemplateId: "D04AC939",
    exerciseTitle: "Squat (Barbell)",
    setType: "normal",
    weightKg,
    reps,
    rpe: null,
    ...over,
  });
  const sets = [
    set("2026-01-10", 100, 5), // before the block: e1RM 116.7 sets the start max
    set("2026-02-02", 60, 5, { setType: "warmup" }), // not a working set
    set("2026-02-02", 100, 5),
    set("2026-02-02", 105, 5),
    set("2026-02-09", 110, 3),
    set("2026-02-09", 90, 5, { setType: "dropset" }),
    set("2026-02-09", 80, 12), // working set, counts for tonnage/intensity, not judged for hardness
    set("2026-02-09", 100, 3, { exerciseTemplateId: "CE1054CE", exerciseTitle: "Pause Squat (Barbell)" }), // variation: excluded
    set("2026-03-05", 200, 1), // after the block
  ];
  const daily = dailyBests(sets, powerlifting);
  const stats = blockStats({ startDate: "2026-02-01", endDate: "2026-02-28" }, sets, daily, powerlifting, "2026-03-10");

  it("summarises competition working sets inside the block", () => {
    const s = stats.squat;
    expect(s.sessions).toBe(2);
    expect(s.workingSets).toBe(4);
    expect(s.tonnageKg).toBe(100 * 5 + 105 * 5 + 110 * 3 + 80 * 12);
    expect(s.top).toMatchObject({ date: "2026-02-02", weightKg: 105, reps: 5 });
    expect(s.startKg).toBeCloseTo(100 * (1 + 5 / 30), 6);
    expect(s.startBasis).toBe("before");
    expect(s.bestKg).toBeCloseTo(105 * (1 + 5 / 30), 6);
    expect(s.changeKg).toBeCloseTo(5 * (1 + 5 / 30), 6);
    expect(s.avgIntensity).toBeCloseTo((100 + 105 + 110 + 80) / 4 / s.startKg!, 6);
    // 100×5 vs max 116.7 → RIR 0 hard; 105×5 hard; 110×3 vs 122.5 → RIR 0.4 hard; 80×12 not judged
    expect(s.hardSets).toBe(3);
  });

  it("uses the best within the block, not the deload at the end or older sets", () => {
    const deload = [
      set("2026-01-20", 130, 1), // before: max going in 130
      set("2026-02-03", 125, 1), // block peak
      set("2026-02-24", 90, 3), // deload week at the end
    ];
    const s = blockStats({ startDate: "2026-02-01", endDate: "2026-02-28" }, deload, dailyBests(deload, powerlifting), powerlifting, "2026-03-10").squat;
    expect(s.startKg).toBe(130);
    expect(s.bestKg).toBe(125); // not 130 (an older set still in the window) and not the deload
    expect(s.changeKg).toBe(-5);
  });

  it("falls back to the block's first session when nothing came before, and handles untrained lifts", () => {
    const fresh = blockStats({ startDate: "2026-02-01", endDate: null }, sets.slice(1, 4), dailyBests(sets.slice(1, 4), powerlifting), powerlifting, "2026-02-20");
    expect(fresh.squat.startBasis).toBe("first-session");
    expect(fresh.squat.changeKg).toBeCloseTo(0, 6);
    expect(fresh.bench).toMatchObject({ sessions: 0, workingSets: 0, top: null, startKg: null, startBasis: null, bestKg: null, changeKg: null, avgIntensity: null });
  });
});
