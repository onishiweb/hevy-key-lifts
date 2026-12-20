import { describe, expect, it } from "vitest";
import type { DailyBest } from "./history";
import { currentBests, liftSeries, nearestBodyweight, totalOf } from "./totals";

type L = "squat" | "bench" | "deadlift";
const LIFTS = ["squat", "bench", "deadlift"] as const;
const row = (date: string, lift: L, e1rmKg: number, kind: "competition" | "variation" = "competition"): DailyBest<L> => ({
  date, lift, kind, e1rmKg, exerciseTemplateId: "X", exerciseTitle: "X", method: "epley", weightKg: 1, reps: 1, rpe: null,
});

describe("currentBests", () => {
  const rows = [
    row("2026-10-01", "squat", 150), // outside 8 weeks of 2026-12-20
    row("2026-10-25", "squat", 140), // exactly 56 days before: excluded (window is (asOf−56, asOf])
    row("2026-10-26", "squat", 130), // 55 days before: included
    row("2026-12-18", "squat", 128),
    row("2026-12-18", "squat", 160, "variation"),
    row("2026-12-16", "bench", 90),
    row("2026-12-21", "bench", 99), // after asOf
  ];

  it("takes the best competition e1RM per lift in the trailing window", () => {
    const best = currentBests(rows, "2026-12-20");
    expect(best.squat?.e1rmKg).toBe(130);
    expect(best.bench?.e1rmKg).toBe(90);
    expect(best.deadlift).toBeUndefined();
  });

  it("supports other windows and prefers the most recent on ties", () => {
    expect(currentBests(rows, "2026-12-20", 365).squat?.e1rmKg).toBe(150);
    const tie = currentBests([row("2026-12-01", "bench", 90), row("2026-12-10", "bench", 90)], "2026-12-20");
    expect(tie.bench?.date).toBe("2026-12-10");
  });
});

describe("totalOf", () => {
  it("sums only when every lift is present", () => {
    expect(totalOf(LIFTS, { squat: 120, bench: 90, deadlift: 130 })).toBe(340);
    expect(totalOf(LIFTS, { squat: 120, bench: 90 })).toBeNull();
    expect(totalOf(LIFTS, { squat: 120, bench: Number.NaN, deadlift: 1 })).toBeNull();
  });
});

describe("nearestBodyweight", () => {
  const bws = [
    { date: "2026-11-03", kg: 112 },
    { date: "2026-12-20", kg: 111 },
    { date: "2026-12-10", kg: 113 },
  ];
  it("finds the closest entry either side", () => {
    expect(nearestBodyweight(bws, "2026-12-19")?.kg).toBe(111);
    expect(nearestBodyweight(bws, "2026-11-01")?.kg).toBe(112);
    expect(nearestBodyweight(bws, "2027-03-01")?.kg).toBe(111);
  });
  it("breaks ties towards the earlier entry and handles no data", () => {
    expect(nearestBodyweight(bws, "2026-12-15")?.kg).toBe(113);
    expect(nearestBodyweight([{ date: "2026-12-20", kg: 1 }, { date: "2026-12-10", kg: 2 }], "2026-12-15")?.kg).toBe(2);
    expect(nearestBodyweight([], "2026-12-15")).toBeNull();
  });
});

describe("liftSeries", () => {
  const rows = [
    row("2026-08-26", "bench", 76),
    row("2026-10-20", "squat", 113.3),
    row("2026-10-25", "squat", 107.9),
    row("2026-10-26", "bench", 77.1), // 61 days after the last bench: a break
    row("2026-12-16", "bench", 90),
    row("2026-12-16", "squat", 999, "variation"), // never in the competition series
    row("2026-12-18", "squat", 120),
  ];
  const series = liftSeries(rows, LIFTS);

  it("samples each lift only on its own sessions (no dip on other lifts' days)", () => {
    expect(series.squat.map((p) => [p.date, p.e1rmKg])).toEqual([
      ["2026-10-20", 113.3],
      ["2026-10-25", 113.3], // rolling best still includes 20 Oct
      ["2026-12-18", 120],
    ]);
    expect(series.squat[1]!.sessionE1rmKg).toBe(107.9);
  });

  it("marks breaks longer than the window, and drops expired sets", () => {
    expect(series.bench.map((p) => [p.date, p.e1rmKg, p.breakBefore, p.daysSincePrevious])).toEqual([
      ["2026-08-26", 76, false, null],
      ["2026-10-26", 77.1, true, 61],
      ["2026-12-16", 90, false, 51],
    ]);
    // 18 Dec squat: 20 Oct and 25 Oct are both > 8 weeks back, so only 120 counts
    expect(series.squat[2]).toMatchObject({ e1rmKg: 120, breakBefore: false, daysSincePrevious: 54 });
  });

  it("extends each line to asOf with the current max, matching the totals", () => {
    const withToday = liftSeries(
      [row("2026-10-20", "deadlift", 136.2), row("2026-12-14", "deadlift", 130), row("2026-08-01", "bench", 80)],
      LIFTS,
      56,
      "2026-12-20",
    );
    // 20 Oct has aged out by 20 Dec, so the line ends at 130, like the tile.
    expect(withToday.deadlift.map((p) => [p.date, p.e1rmKg, p.isAsOf])).toEqual([
      ["2026-10-20", 136.2, false],
      ["2026-12-14", 136.2, false],
      ["2026-12-20", 130, true],
    ]);
    expect(withToday.deadlift.at(-1)).toMatchObject({ sessionE1rmKg: null, daysSincePrevious: 6 });
    // Nothing in the window any more: the line just ends at the last session.
    expect(withToday.bench.map((p) => p.date)).toEqual(["2026-08-01"]);
    // asOf on the last session day adds nothing.
    expect(liftSeries([row("2026-12-20", "squat", 1)], LIFTS, 56, "2026-12-20").squat).toHaveLength(1);
  });

  it("returns empty series for untrained lifts", () => {
    expect(series.deadlift).toEqual([]);
  });
});
