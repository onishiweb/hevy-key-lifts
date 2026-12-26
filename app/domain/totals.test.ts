import { describe, expect, it } from "vitest";
import type { BestSingle, DailyBest } from "./history";
import { bestSingleSeries, currentBests, liftSeries, maxAsOf, nearestBodyweight, rollingSeries, SINGLE_RESET_SHARE, totalOf, variationSummaries } from "./totals";

type L = "squat" | "bench" | "deadlift";
const LIFTS = ["squat", "bench", "deadlift"] as const;
const row = (
  date: string,
  lift: L,
  e1rmKg: number,
  kind: "competition" | "variation" = "competition",
  topSingleKg: number | null = null,
): DailyBest<L> => ({
  date, lift, kind, e1rmKg, exerciseTemplateId: "X", exerciseTitle: "X", method: "epley", weightKg: 1, reps: 1, rpe: null, topSingleKg,
});
const dayNum = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);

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
    expect(series.squat.map((p) => [p.date, p.kg])).toEqual([
      ["2026-10-20", 113.3],
      ["2026-10-25", 113.3], // rolling best still includes 20 Oct
      ["2026-12-18", 120],
    ]);
    expect(series.squat[1]!.sessionKg).toBe(107.9);
  });

  it("marks breaks longer than the window, and drops expired sets", () => {
    expect(series.bench.map((p) => [p.date, p.kg, p.breakBefore, p.daysSincePrevious])).toEqual([
      ["2026-08-26", 76, false, null],
      ["2026-10-26", 77.1, true, 61],
      ["2026-12-16", 90, false, 51],
    ]);
    // 18 Dec squat: 20 Oct and 25 Oct are both > 8 weeks back, so only 120 counts
    expect(series.squat[2]).toMatchObject({ kg: 120, breakBefore: false, daysSincePrevious: 54 });
  });

  it("ends each line at the lift's last session", () => {
    expect(series.squat.at(-1)!.date).toBe("2026-12-18");
    expect(series.bench.at(-1)!.date).toBe("2026-12-16");
  });

  it("returns empty series for untrained lifts", () => {
    expect(series.deadlift).toEqual([]);
  });
});

describe("bestSingleSeries", () => {
  const single = (date: string, lift: L, weightKg: number): BestSingle<L> => ({
    date, lift, weightKg, rpe: null, exerciseTemplateId: "X", exerciseTitle: "X",
  });

  it("carries the heaviest single to date, never dropping or breaking after a long gap", () => {
    const series = bestSingleSeries(
      [single("2026-12-01", "squat", 120), single("2026-01-01", "squat", 130), single("2026-12-10", "squat", 135), single("2026-12-05", "bench", 90)],
      LIFTS,
    );
    expect(series.squat.map((p) => [p.date, p.kg, p.sessionKg, p.breakBefore, p.daysSincePrevious])).toEqual([
      ["2026-01-01", 130, 130, false, null],
      ["2026-12-01", 130, 120, false, 334],
      ["2026-12-10", 135, 135, false, 9],
    ]);
    expect(series.bench.map((p) => p.kg)).toEqual([90]);
    expect(series.deadlift).toEqual([]);
  });
});

describe("rollingSeries", () => {
  it("sorts its input", () => {
    expect(rollingSeries([{ date: "2026-02-01", e1rm: 2 }, { date: "2026-01-01", e1rm: 1 }]).map((p) => p.date)).toEqual([
      "2026-01-01",
      "2026-02-01",
    ]);
  });
});

describe("variationSummaries", () => {
  const v = (date: string, id: string, title: string, e1rmKg: number) => ({ ...row(date, "squat", e1rmKg, "variation"), exerciseTemplateId: id, exerciseTitle: title });
  const rows = [
    v("2026-06-01", "CE1054CE", "Pause Squat (Barbell)", 110),
    v("2026-11-30", "CE1054CE", "Pause Squat (Barbell)", 100),
    v("2026-12-10", "CE1054CE", "Pause Squat (Barbell)", 104),
    v("2026-03-01", "5046D0A9", "Front Squat", 90),
    row("2026-12-10", "squat", 120), // competition: ignored here
    { ...row("2026-12-10", "bench", 80, "variation"), exerciseTemplateId: "50DFDFAB", exerciseTitle: "Incline" }, // other lift
  ];

  it("summarises each variation, most-trained first, relative to the competition max", () => {
    const [pause, front, ...rest] = variationSummaries(rows, "squat", "2026-12-20", 120);
    expect(rest).toEqual([]);
    expect(pause).toMatchObject({
      exerciseTemplateId: "CE1054CE",
      sessions: 3,
      sessionsInWindow: 2,
      firstDate: "2026-06-01",
      lastDate: "2026-12-10",
      bestKg: 110,
      bestDate: "2026-06-01",
      recentBestKg: 104,
    });
    expect(pause!.ofCompetition).toBeCloseTo(104 / 120, 6);
    expect(pause!.series.map((p) => [p.date, p.kg, p.breakBefore])).toEqual([
      ["2026-06-01", 110, false],
      ["2026-11-30", 100, true],
      ["2026-12-10", 104, false],
    ]);
    expect(front).toMatchObject({ sessions: 1, recentBestKg: null, ofCompetition: null });
  });

  it("has no ratio without a competition max", () => {
    expect(variationSummaries(rows, "squat", "2026-12-20", null)[0]!.ofCompetition).toBeNull();
    expect(variationSummaries(rows, "deadlift", "2026-12-20", 100)).toEqual([]);
  });
});

describe("heavy singles override older estimates", () => {
  // The real deadlift case: 107.5 × 8 on 20 Oct (est. 136), then a 130 single on 14 Dec.
  const deadlift = [row("2026-10-20", "deadlift", 136), row("2026-12-14", "deadlift", 130, "competition", 130)];

  it("ends the line on the single instead of floating above it", () => {
    expect(liftSeries(deadlift, LIFTS).deadlift.map((p) => [p.date, p.kg])).toEqual([
      ["2026-10-20", 136],
      ["2026-12-14", 130],
    ]);
  });

  it("agrees with the current max (tiles/totals) and the blocks' max", () => {
    expect(currentBests(deadlift, "2026-12-14").deadlift?.e1rmKg).toBe(130);
    expect(currentBests(deadlift, "2026-12-20").deadlift?.e1rmKg).toBe(130);
    expect(maxAsOf(deadlift, "deadlift", dayNum("2026-12-14"))).toBe(130);
  });

  it("ignores light technique singles", () => {
    const light = [row("2026-10-20", "deadlift", 136), row("2026-11-10", "deadlift", 110, "competition", 100)];
    expect(100 / 136).toBeLessThan(SINGLE_RESET_SHARE);
    expect(liftSeries(light, LIFTS).deadlift.at(-1)!.kg).toBe(136);
  });

  it("keeps later and same-day sets after the single", () => {
    const rows = [
      row("2026-10-01", "squat", 125),
      row("2026-11-01", "squat", 118, "competition", 115), // 115 ≥ 90% of 125: reset; same-day best is 118
      row("2026-11-08", "squat", 121),
    ];
    expect(liftSeries(rows, LIFTS).squat.map((p) => p.kg)).toEqual([125, 118, 121]);
    expect(currentBests(rows, "2026-11-10").squat?.e1rmKg).toBe(121);
  });

  it("only resets inside the window", () => {
    expect(maxAsOf([row("2026-10-20", "deadlift", 136)], "deadlift", dayNum("2026-12-20"))).toBeNull();
    expect(maxAsOf([], "deadlift", dayNum("2026-12-20"))).toBeNull();
  });
});
