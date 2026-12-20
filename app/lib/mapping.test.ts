import { describe, expect, it } from "vitest";
import { choiceOptions, decodeChoice, encodeChoice } from "./mapping";

const LIFTS = ["squat", "bench", "deadlift"] as const;

describe("mapping choices", () => {
  it("round-trips every option", () => {
    for (const { value } of choiceOptions(LIFTS, (l) => l)) {
      const c = decodeChoice(value, LIFTS);
      expect(c).not.toBeNull();
      expect(encodeChoice(c!)).toBe(value);
    }
  });

  it("normalises ignored choices", () => {
    expect(encodeChoice({ lift: "squat", kind: "ignore" })).toBe("ignore");
    expect(encodeChoice({ lift: null, kind: "competition" })).toBe("ignore");
  });

  it("rejects unknown lifts and kinds", () => {
    expect(decodeChoice("press:competition", LIFTS)).toBeNull();
    expect(decodeChoice("squat:ignore", LIFTS)).toBeNull();
    expect(decodeChoice("squat", LIFTS)).toBeNull();
  });

  it("lists not counted first, then each lift's competition and variation", () => {
    expect(choiceOptions(LIFTS, (l) => l.toUpperCase()).map((o) => o.label)).toEqual([
      "Not counted",
      "SQUAT: competition",
      "SQUAT: variation",
      "BENCH: competition",
      "BENCH: variation",
      "DEADLIFT: competition",
      "DEADLIFT: variation",
    ]);
  });
});
