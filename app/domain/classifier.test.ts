import { describe, expect, it } from "vitest";
import { classifyCustomName, powerlifting, STOCK_TEMPLATES, type Lift } from "~/disciplines/powerlifting";
import { classifyExercise, isStockTemplateId, type MappingOverride } from "./classifier";

const CUSTOM_ID = "6d0a2855-1111-4222-8333-944455556666";
const classify = (templateId: string, title: string, overrides?: Map<string, MappingOverride<Lift>>) =>
  classifyExercise({ templateId, title }, powerlifting, overrides);

describe("isStockTemplateId", () => {
  it("distinguishes stock and custom ids", () => {
    expect(isStockTemplateId("D04AC939")).toBe(true);
    expect(isStockTemplateId(CUSTOM_ID)).toBe(false);
    expect(isStockTemplateId("d04ac939")).toBe(false);
  });
});

describe("stock templates", () => {
  it("maps the competition lifts", () => {
    expect(classify("D04AC939", "Squat (Barbell)")).toEqual({ lift: "squat", kind: "competition", source: "stock" });
    expect(classify("79D0BB3A", "Bench Press (Barbell)")).toMatchObject({ lift: "bench", kind: "competition" });
    expect(classify("C6272009", "Deadlift (Barbell)")).toMatchObject({ lift: "deadlift", kind: "competition" });
  });

  it("counts sumo and conventional as competition deadlift", () => {
    expect(classify("D20D7BBE", "Sumo Deadlift")).toMatchObject({ lift: "deadlift", kind: "competition" });
  });

  it("treats Full Squat as a variation and Good Morning as ignored (decisions)", () => {
    expect(classify("1283BBA6", "Full Squat")).toMatchObject({ lift: "squat", kind: "variation" });
    expect(classify("4180C405", "Good Morning (Barbell)")).toEqual({ lift: null, kind: "ignore", source: "stock" });
  });

  it("ignores unlisted stock templates even when the name says squat", () => {
    for (const [id, title] of [
      ["3D0C7C75", "Goblet Squat"],
      ["1E42FD5F", "Hack Squat (Machine)"],
      ["B5D3A742", "Bulgarian Split Squat (Dumbbell)"],
      ["3601968B", "Bench Press (Dumbbell)"],
    ]) {
      expect(classify(id!, title!)).toEqual({ lift: null, kind: "ignore", source: "none" });
    }
  });

  it("only lists well-formed stock ids", () => {
    for (const id of Object.keys(STOCK_TEMPLATES)) expect(isStockTemplateId(id)).toBe(true);
  });
});

describe("custom exercises by name", () => {
  it.each([
    ["Pause Bench Press", "bench", "variation"],
    ["Pause Deadlift", "deadlift", "variation"],
    ["Paused Squat", "squat", "variation"],
    ["Spoto Press", "bench", "variation"],
    ["Larsen Press", "bench", "variation"],
    ["Pin Press", "bench", "variation"],
    ["Close Grip Bench", "bench", "variation"],
    ["Tempo Squat 3-1-0", "squat", "variation"],
    ["SSB Squat", "squat", "variation"],
    ["Safety Bar Squat", "squat", "variation"],
    ["High Bar Squat", "squat", "variation"],
    ["Deficit Deadlift", "deadlift", "variation"],
    ["Block Pull", "deadlift", "variation"],
    ["Stiff Leg Deadlift", "deadlift", "variation"],
    ["RDL", "deadlift", "variation"],
    ["Box Squat", "squat", "variation"],
    ["Competition Squat", "squat", "competition"],
    ["Comp Bench", "bench", "competition"],
    ["Bench Press (Barbell)", "bench", "competition"],
    ["Low Bar Squat", "squat", "competition"],
    ["Sumo Deadlift", "deadlift", "competition"],
    ["Conventional Deadlift", "deadlift", "competition"],
    ["Pausé Squat", "squat", "variation"],
  ] as const)("%s → %s %s", (title, lift, kind) => {
    expect(classify(CUSTOM_ID, title)).toEqual({ lift, kind, source: "name" });
  });

  it.each([
    "Squat Hold",
    "Bosu Ball Squat",
    "Goblet Squat",
    "Dumbbell Bench Press",
    "Neutral Dumbell Press",
    "Close Grip EZ Bar Press",
    "Smith Machine Squat",
    "Bench Dips",
    "Single Leg RDL",
    "Bench Squat", // ambiguous: two base lifts
    "Lat Pulldown",
    "Hip Thrust",
    "",
    "!!!",
  ])("%s → ignored", (title) => {
    expect(classify(CUSTOM_ID, title)).toEqual({ lift: null, kind: "ignore", source: "none" });
  });

  it("never name-matches stock ids", () => {
    expect(classifyCustomName("Pause Squat")).not.toBeNull();
    expect(classify("ABCDEF12", "Pause Squat")).toEqual({ lift: null, kind: "ignore", source: "none" });
  });
});

describe("user overrides", () => {
  it("always win, in both directions", () => {
    const overrides = new Map<string, MappingOverride<Lift>>([
      ["1283BBA6", { lift: "squat", kind: "competition" }],
      ["D04AC939", { lift: null, kind: "ignore" }],
      [CUSTOM_ID, { lift: "bench", kind: "variation" }],
    ]);
    expect(classify("1283BBA6", "Full Squat", overrides)).toEqual({ lift: "squat", kind: "competition", source: "user" });
    expect(classify("D04AC939", "Squat (Barbell)", overrides)).toEqual({ lift: null, kind: "ignore", source: "user" });
    expect(classify(CUSTOM_ID, "Squat Hold", overrides)).toEqual({ lift: "bench", kind: "variation", source: "user" });
  });

  it("normalises contradictory overrides to ignore", () => {
    const overrides = new Map<string, MappingOverride<Lift>>([
      ["79D0BB3A", { lift: "bench", kind: "ignore" }],
      ["C6272009", { lift: null, kind: "competition" }],
    ]);
    expect(classify("79D0BB3A", "Bench", overrides)).toEqual({ lift: null, kind: "ignore", source: "user" });
    expect(classify("C6272009", "Deadlift", overrides)).toEqual({ lift: null, kind: "ignore", source: "user" });
  });
});
