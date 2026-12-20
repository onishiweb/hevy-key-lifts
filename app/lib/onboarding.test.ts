import { describe, expect, it } from "vitest";
import { lbToKg } from "~/domain/units";
import { parseBodyweight, parseOnboardingForm } from "./onboarding";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

describe("parseOnboardingForm", () => {
  it("parses a complete kg form", () => {
    expect(parseOnboardingForm(form({ unit: "kg", sex: "f", bodyweight: "62.5" }))).toEqual({
      ok: true,
      values: { unit: "kg", sex: "f", bodyweightKg: 62.5, bodyweightFromHevy: false },
    });
  });

  it("converts lb to kg and accepts a decimal comma", () => {
    const r = parseOnboardingForm(form({ unit: "lb", sex: "m", bodyweight: "200,5" }));
    expect(r.ok && r.values.bodyweightKg).toBeCloseTo(lbToKg(200.5), 2);
  });

  it("allows prefer-not-to-say and an empty bodyweight", () => {
    expect(parseOnboardingForm(form({ unit: "kg", sex: "unspecified", bodyweight: "" }))).toEqual({
      ok: true,
      values: { unit: "kg", sex: null, bodyweightKg: null, bodyweightFromHevy: false },
    });
  });

  it("detects an unchanged Hevy prefill", () => {
    const kg = parseOnboardingForm(form({ unit: "kg", sex: "m", bodyweight: "93.4", prefillKg: "93.4" }));
    expect(kg.ok && kg.values.bodyweightFromHevy).toBe(true);
    // 93.4 kg shown as 205.9 lb, submitted unchanged
    const lb = parseOnboardingForm(form({ unit: "lb", sex: "m", bodyweight: "205.9", prefillKg: "93.4" }));
    expect(lb.ok && lb.values.bodyweightFromHevy).toBe(true);
    const edited = parseOnboardingForm(form({ unit: "kg", sex: "m", bodyweight: "92", prefillKg: "93.4" }));
    expect(edited.ok && edited.values.bodyweightFromHevy).toBe(false);
  });

  it("reports each invalid field", () => {
    expect(parseOnboardingForm(form({ unit: "stone", sex: "x", bodyweight: "abc" }))).toEqual({
      ok: false,
      errors: {
        unit: "Choose kg or lb.",
        sex: "Choose an option.",
        bodyweight: "Enter a number, e.g. 82.5.",
      },
    });
    expect(parseOnboardingForm(form({ unit: "kg", sex: "m", bodyweight: "-5" }))).toMatchObject({ ok: false });
  });

  it("rejects implausible weights with a unit hint", () => {
    expect(parseOnboardingForm(form({ unit: "kg", sex: "m", bodyweight: "190lb" }))).toMatchObject({ ok: false });
    expect(parseOnboardingForm(form({ unit: "kg", sex: "m", bodyweight: "400" }))).toEqual({
      ok: false,
      errors: { bodyweight: "That doesn't look right. Enter your bodyweight in kg." },
    });
    expect(parseOnboardingForm(form({ unit: "lb", sex: "m", bodyweight: "40" }))).toEqual({
      ok: false,
      errors: { bodyweight: "That doesn't look right. Enter your bodyweight in lb." },
    });
  });
});

describe("parseBodyweight", () => {
  it("parses, converts and validates on its own", () => {
    expect(parseBodyweight("93,4", "kg")).toEqual({ kg: 93.4 });
    expect(parseBodyweight(" ", "kg")).toEqual({ kg: null });
    expect(parseBodyweight(null, "kg")).toEqual({ kg: null });
    expect(parseBodyweight("x", "lb")).toEqual({ error: "Enter a number, e.g. 82.5." });
    expect(parseBodyweight("40", "lb")).toEqual({ error: "That doesn't look right. Enter your bodyweight in lb." });
  });
});
