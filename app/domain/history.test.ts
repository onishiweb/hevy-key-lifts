import { describe, expect, it } from "vitest";
import { powerlifting, type Lift } from "~/disciplines/powerlifting";
import type { MappingOverride } from "./classifier";
import { epley } from "./e1rm";
import { dailyBests, utcDay, withRunningPr } from "./history";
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
