import { describe, expect, it } from "vitest";
import { ipfGlCoefficient, ipfGlPoints } from "./powerlifting";

describe("IPF GL", () => {
  // Worked examples from the IPF GL coefficients document (May 2020).
  it("matches the IPF example: men's equipped powerlifting", () => {
    expect(ipfGlCoefficient(92.04, "m", "equipped", "total")).toBe(0.109039);
    expect(ipfGlPoints(1035, 92.04, "m", "equipped", "total")).toBe(112.855365);
  });

  it("matches the IPF example: women's classic bench press", () => {
    expect(ipfGlCoefficient(70.5, "f", "raw", "bench")).toBe(0.790069);
    expect(ipfGlPoints(122.5, 70.5, "f", "raw", "bench")).toBe(96.783453);
  });

  it("computes classic totals with the classic coefficients (default event)", () => {
    // 100 / (1199.72839 − 1025.18162·e^(−0.00921·93)) ≈ 0.130818
    expect(ipfGlPoints(700, 93, "m", "raw")).toBeCloseTo(91.57, 2);
    // 100 / (610.32796 − 1045.59282·e^(−0.03048·63)) ≈ 0.218783
    expect(ipfGlPoints(400, 63, "f", "raw")).toBeCloseTo(87.51, 1);
  });

  it("refuses to score outside the formula's range", () => {
    expect(ipfGlPoints(0, 93, "m", "raw")).toBeNull();
    expect(ipfGlPoints(500, 39.9, "m", "raw")).toBeNull();
    expect(ipfGlPoints(300, 34, "f", "raw")).toBeNull();
    expect(ipfGlPoints(300, 35, "f", "raw")).not.toBeNull();
    expect(ipfGlPoints(500, Number.NaN, "m", "raw")).toBeNull();
  });
});
