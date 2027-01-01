import { describe, expect, it } from "vitest";
import { powerlifting, type Lift } from "~/disciplines/powerlifting";
import type { MappingOverride } from "./classifier";
import { epley } from "./e1rm";
import { bestSinglePerLift, dailyBests, dailySingles, prEvents, utcDay, withRunningPr } from "./history";

// The pages get each lift's best single this way: per-day singles, then the best per lift.
const bestSingles = (...args: Parameters<typeof dailySingles<Lift>>) => bestSinglePerLift(dailySingles(...args));
import type { LoggedSet } from "./types";

const at = (iso: string) => new Date(iso);
const s = (over: Partial<LoggedSet>): LoggedSet => ({
  performedAt: at("2026-12-01T08:00:00Z"),
  exerciseTemplateId: "D04AC939",
  exerciseTitle: "Squat (Barbell)",
  setType: "normal",
  weightKg: 100,
  reps: 5,
  rpe: null,
  ...over,
});

describe("utcDay", () => {
  it("uses the UTC calendar day", () => {
    expect(utcDay(at("2026-12-01T23:59:59Z"))).toBe("2026-12-01");
    expect(utcDay(at("2026-12-02T00:30:00+01:00"))).toBe("2026-12-01");
  });
});

describe("dailyBests", () => {
  it("keeps the best competition set per lift per day and traces it to the set", () => {
    const rows = dailyBests(
      [
        s({ setType: "warmup", weightKg: 200, reps: 1 }), // ignored warmup
        s({ weightKg: 140, reps: 5 }),
        s({ weightKg: 150, reps: 3 }),
        s({ weightKg: 120, reps: 12 }), // >10 reps ignored
      ],
      powerlifting,
    );
    expect(rows).toEqual([
      {
        date: "2026-12-01",
        lift: "squat",
        kind: "competition",
        exerciseTemplateId: "D04AC939",
        exerciseTitle: "Squat (Barbell)",
        e1rmKg: epley(150, 3),
        method: "epley",
        weightKg: 150,
        reps: 3,
        rpe: null,
        topSingleKg: null, // the 200 single was a warmup
      },
    ]);
  });

  it("combines sumo and conventional into one competition deadlift series", () => {
    const rows = dailyBests(
      [
        s({ exerciseTemplateId: "C6272009", exerciseTitle: "Deadlift (Barbell)", weightKg: 200, reps: 3 }),
        s({ exerciseTemplateId: "D20D7BBE", exerciseTitle: "Sumo Deadlift", weightKg: 210, reps: 3 }),
      ],
      powerlifting,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ lift: "deadlift", kind: "competition", exerciseTitle: "Sumo Deadlift", weightKg: 210 });
  });

  it("keeps variations separate per template and never in the competition series", () => {
    const rows = dailyBests(
      [
        s({ weightKg: 140, reps: 3 }),
        s({ exerciseTemplateId: "CE1054CE", exerciseTitle: "Pause Squat (Barbell)", weightKg: 180, reps: 1 }),
        s({ exerciseTemplateId: "5046D0A9", exerciseTitle: "Front Squat", weightKg: 110, reps: 3 }),
      ],
      powerlifting,
    );
    expect(rows.map((r) => [r.kind, r.exerciseTitle, r.e1rmKg])).toEqual([
      ["competition", "Squat (Barbell)", epley(140, 3)],
      ["variation", "Front Squat", epley(110, 3)],
      ["variation", "Pause Squat (Barbell)", 180],
    ]);
  });

  it("skips ignored and unclassified exercises, and sets without an estimate", () => {
    const rows = dailyBests(
      [
        s({ exerciseTemplateId: "3D0C7C75", exerciseTitle: "Goblet Squat" }),
        s({ exerciseTemplateId: "4180C405", exerciseTitle: "Good Morning (Barbell)" }),
        s({ weightKg: null }),
      ],
      powerlifting,
    );
    expect(rows).toEqual([]);
  });

  it("applies user overrides", () => {
    const overrides = new Map<string, MappingOverride<Lift>>([["1283BBA6", { lift: "squat", kind: "competition" }]]);
    const rows = dailyBests([s({ exerciseTemplateId: "1283BBA6", exerciseTitle: "Full Squat" })], powerlifting, overrides);
    expect(rows[0]).toMatchObject({ lift: "squat", kind: "competition" });
  });

  it("sorts by date, then S/B/D order, competition before variations", () => {
    const rows = dailyBests(
      [
        s({ performedAt: at("2026-12-02T08:00:00Z"), exerciseTemplateId: "79D0BB3A", exerciseTitle: "Bench Press (Barbell)" }),
        s({ performedAt: at("2026-12-02T08:00:00Z"), exerciseTemplateId: "CE1054CE", exerciseTitle: "Pause Squat (Barbell)" }),
        s({ performedAt: at("2026-12-02T08:00:00Z") }),
        s({ performedAt: at("2026-12-01T08:00:00Z"), exerciseTemplateId: "C6272009", exerciseTitle: "Deadlift (Barbell)" }),
      ],
      powerlifting,
    );
    expect(rows.map((r) => `${r.date} ${r.lift} ${r.kind}`)).toEqual([
      "2026-12-01 deadlift competition",
      "2026-12-02 squat competition",
      "2026-12-02 squat variation",
      "2026-12-02 bench competition",
    ]);
  });
});

describe("withRunningPr", () => {
  it("flags days that beat every earlier day in the same series", () => {
    const rows = dailyBests(
      [
        s({ performedAt: at("2026-12-01T08:00:00Z"), weightKg: 140, reps: 3 }),
        s({ performedAt: at("2026-12-03T08:00:00Z"), weightKg: 130, reps: 3 }),
        s({ performedAt: at("2026-12-05T08:00:00Z"), weightKg: 145, reps: 3 }),
        s({ performedAt: at("2026-12-05T08:00:00Z"), exerciseTemplateId: "CE1054CE", exerciseTitle: "Pause Squat (Barbell)", weightKg: 100, reps: 3 }),
      ],
      powerlifting,
    );
    expect(withRunningPr(rows).map((r) => [r.date, r.kind, r.isPr])).toEqual([
      ["2026-12-01", "competition", true],
      ["2026-12-03", "competition", false],
      ["2026-12-05", "competition", true],
      ["2026-12-05", "variation", true],
    ]);
  });
});

describe("bestSinglePerLift (via dailySingles)", () => {
  it("returns the heaviest actual single per competition lift, regardless of RPE", () => {
    const best = bestSingles(
      [
        s({ weightKg: 95, reps: 8 }), // big e1RM, but not a single
        s({ performedAt: at("2026-12-10T08:00:00Z"), weightKg: 120, reps: 1 }),
        s({ performedAt: at("2026-11-10T08:00:00Z"), weightKg: 117.5, reps: 1, rpe: 9 }),
        s({ exerciseTemplateId: "D20D7BBE", exerciseTitle: "Sumo Deadlift", weightKg: 130, reps: 1, rpe: 8 }),
        s({ exerciseTemplateId: "C6272009", exerciseTitle: "Deadlift (Barbell)", weightKg: 125, reps: 1 }),
      ],
      powerlifting,
    );
    expect(best.squat).toEqual({
      lift: "squat",
      date: "2026-12-10",
      weightKg: 120,
      rpe: null,
      exerciseTemplateId: "D04AC939",
      exerciseTitle: "Squat (Barbell)",
    });
    expect(best.deadlift).toMatchObject({ weightKg: 130, rpe: 8, exerciseTitle: "Sumo Deadlift" });
    expect(best.bench).toBeUndefined();
  });

  it("ignores warmups, dropsets, variations and ignored exercises; counts failure sets", () => {
    const best = bestSingles(
      [
        s({ setType: "warmup", weightKg: 200, reps: 1 }),
        s({ setType: "dropset", weightKg: 190, reps: 1 }),
        s({ exerciseTemplateId: "CE1054CE", exerciseTitle: "Pause Squat (Barbell)", weightKg: 180, reps: 1 }),
        s({ exerciseTemplateId: "3D0C7C75", exerciseTitle: "Goblet Squat", weightKg: 170, reps: 1 }),
        s({ weightKg: null, reps: 1 }),
        s({ setType: "failure", weightKg: 110, reps: 1 }),
      ],
      powerlifting,
    );
    expect(best.squat).toMatchObject({ weightKg: 110 });
  });

  it("breaks ties towards the most recent single", () => {
    const best = bestSingles(
      [
        s({ performedAt: at("2026-12-10T08:00:00Z"), weightKg: 120, reps: 1 }),
        s({ performedAt: at("2026-10-10T08:00:00Z"), weightKg: 120, reps: 1 }),
        s({ performedAt: at("2026-12-12T08:00:00Z"), weightKg: 120, reps: 1 }),
      ],
      powerlifting,
    );
    expect(best.squat?.date).toBe("2026-12-12");
  });

  it("respects overrides (a promoted variation can set the best single)", () => {
    const overrides = new Map<string, MappingOverride<Lift>>([["1283BBA6", { lift: "squat", kind: "competition" }]]);
    const best = bestSingles([s({ exerciseTemplateId: "1283BBA6", exerciseTitle: "Full Squat", weightKg: 125, reps: 1 })], powerlifting, overrides);
    expect(best.squat).toMatchObject({ weightKg: 125 });
  });
});

describe("dailySingles and prEvents", () => {
  const sets = [
    s({ performedAt: at("2026-10-01T08:00:00Z"), weightKg: 110, reps: 1 }),
    s({ performedAt: at("2026-10-01T08:00:00Z"), weightKg: 105, reps: 1 }),
    s({ performedAt: at("2026-11-01T08:00:00Z"), weightKg: 108, reps: 1, rpe: 8 }),
    s({ performedAt: at("2026-12-18T08:00:00Z"), weightKg: 120, reps: 1 }),
    s({ performedAt: at("2026-12-18T08:00:00Z"), setType: "warmup", weightKg: 130, reps: 1 }),
    s({ performedAt: at("2026-12-18T08:00:00Z"), exerciseTemplateId: "CE1054CE", exerciseTitle: "Pause Squat (Barbell)", weightKg: 140, reps: 1 }),
    s({ performedAt: at("2026-12-18T08:00:00Z"), weightKg: 125, reps: 2 }),
    s({ performedAt: at("2026-12-18T08:00:00Z"), weightKg: null, reps: 1 }),
  ];

  it("keeps the heaviest competition single per day", () => {
    expect(dailySingles(sets, powerlifting).map((x) => [x.date, x.weightKg])).toEqual([
      ["2026-10-01", 110],
      ["2026-11-01", 108],
      ["2026-12-18", 120],
    ]);
  });

  it("lists e1RM and single PRs in date order, not counting the first entry", () => {
    const daily = dailyBests(sets, powerlifting);
    const events = prEvents(daily, dailySingles(sets, powerlifting));
    // 108 × 1 @ RPE 8 implies 108 / 0.922 ≈ 117.1, an e1RM PR (but not a heavier single).
    expect(events.map((e) => [e.date, e.type, e.kg, e.previousKg])).toEqual([
      ["2026-11-01", "e1rm", 108 / 0.922, 110],
      ["2026-12-18", "single", 120, 110],
      ["2026-12-18", "e1rm", epley(125, 2), 108 / 0.922],
    ]);
  });
});
