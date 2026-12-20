import { describe, expect, it } from "vitest";
import { kgToLb, lbToKg, roundTo } from "./units";

describe("units", () => {
  it("converts kg and lb both ways", () => {
    expect(kgToLb(100)).toBeCloseTo(220.462, 3);
    expect(lbToKg(kgToLb(182.5))).toBeCloseTo(182.5, 10);
  });

  it("rounds to a plate step", () => {
    expect(roundTo(201.2, 2.5)).toBe(200);
    expect(roundTo(201.3, 2.5)).toBe(202.5);
    expect(roundTo(223, 5)).toBe(225);
  });

  it("rejects a non-positive step", () => {
    expect(() => roundTo(100, 0)).toThrow(RangeError);
  });
});
