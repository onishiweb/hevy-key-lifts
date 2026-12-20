import { describe, expect, it } from "vitest";
import type { DailyBest } from "./history";
import { currentBests, nearestBodyweight, totalOf, trendSeries } from "./totals";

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

describe("trendSeries", () => {
  it("gives each lift's rolling best on every training day", () => {
    const series = trendSeries(
      [
        row("2026-01-01", "squat", 100),
        row("2026-01-10", "bench", 70),
        row("2026-01-20", "squat", 95),
        row("2026-01-20", "squat", 200, "variation"),
        row("2026-04-01", "bench", 72), // squat has dropped out of the window by now
      ],
      LIFTS,
    );
    expect(series).toEqual([
      { date: "2026-01-01", values: { squat: 100, bench: null, deadlift: null } },
      { date: "2026-01-10", values: { squat: 100, bench: 70, deadlift: null } },
      { date: "2026-01-20", values: { squat: 100, bench: 70, deadlift: null } },
      { date: "2026-04-01", values: { squat: null, bench: 72, deadlift: null } },
    ]);
  });
});
