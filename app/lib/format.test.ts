import { describe, expect, it } from "vitest";
import { formatDate, formatDelta, formatPoints, formatSet, formatWeight, toUnit } from "./format";

describe("weights", () => {
  it("rounds kg to 0.5 and lb to 1", () => {
    expect(toUnit(120.26, "kg")).toBe(120.5);
    expect(toUnit(120.24, "kg")).toBe(120);
    expect(toUnit(100, "lb")).toBe(220);
    expect(formatWeight(120.5, "kg")).toBe("120.5 kg");
    expect(formatWeight(120, "kg")).toBe("120 kg");
    expect(formatWeight(1000, "kg", { suffix: false })).toBe("1,000");
    expect(formatWeight(120, "lb")).toBe("265 lb");
  });

  it("formats signed deltas", () => {
    expect(formatDelta(2.5, "kg")).toBe("+2.5 kg");
    expect(formatDelta(-1, "kg")).toBe("−1 kg");
    expect(formatDelta(0.1, "kg")).toBe("±0 kg");
  });

  it("formats sets and points", () => {
    expect(formatSet({ weightKg: 110, reps: 3, rpe: null }, "kg")).toBe("110 × 3");
    expect(formatSet({ weightKg: 110, reps: 3, rpe: 8.5 }, "kg")).toBe("110 × 3 @ RPE 8.5");
    expect(formatPoints(81.23456)).toBe("81.23");
  });
});

describe("formatDate", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  it("omits the year for the current year", () => {
    expect(formatDate("2026-12-18", now)).toBe("18 Dec");
    expect(formatDate("2025-12-15", now)).toBe("15 Dec 2025");
  });
});
