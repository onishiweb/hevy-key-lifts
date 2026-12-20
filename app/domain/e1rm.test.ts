import { describe, expect, it } from "vitest";
import { epley, estimateE1rm, rpePercent } from "./e1rm";

// Published RTS/Tuchscherer chart: rows = reps 1–10, columns = RPE 10 → 6.
const CHART: Record<number, number[]> = {
  10: [100, 95.5, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9],
  9.5: [97.8, 93.9, 90.7, 87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3],
  9: [95.5, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7],
  8.5: [93.9, 90.7, 87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4],
  8: [92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0],
  7.5: [90.7, 87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7],
  7: [89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0, 65.3],
  6.5: [87.8, 85.0, 82.4, 79.9, 77.4, 75.1, 72.3, 69.4, 66.7, 64.0],
  6: [86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0, 65.3, 62.6],
};

const set = (over: Partial<Parameters<typeof estimateE1rm>[0]>) => ({
  setType: "normal",
  weightKg: 100,
  reps: 5,
  rpe: null,
  ...over,
});

describe("rpePercent", () => {
  it("matches every cell of the published chart", () => {
    for (const [rpe, row] of Object.entries(CHART)) {
      row.forEach((pct, i) => expect(rpePercent(i + 1, Number(rpe))).toBe(pct));
    }
  });

  it("returns null off the chart", () => {
    expect(rpePercent(0, 8)).toBeNull();
    expect(rpePercent(11, 8)).toBeNull();
    expect(rpePercent(2.5, 8)).toBeNull();
    expect(rpePercent(5, 5.5)).toBeNull();
    expect(rpePercent(5, 10.5)).toBeNull();
    expect(rpePercent(5, 8.25)).toBeNull();
  });
});

describe("estimateE1rm", () => {
  it("uses the RPE chart when RPE is logged", () => {
    const r = estimateE1rm(set({ weightKg: 172.5, reps: 3, rpe: 8 }));
    expect(r?.method).toBe("rpe");
    expect(r?.e1rmKg).toBeCloseTo(172.5 / 0.863, 6);
  });

  it("treats a single at RPE 10 as the RPE path (= weight)", () => {
    expect(estimateE1rm(set({ weightKg: 200, reps: 1, rpe: 10 }))).toEqual({ e1rmKg: 200, method: "rpe" });
  });

  it("treats a single without RPE as an actual 1RM", () => {
    expect(estimateE1rm(set({ weightKg: 200, reps: 1 }))).toEqual({ e1rmKg: 200, method: "actual" });
  });

  it("falls back to Epley without RPE, or with an off-chart RPE", () => {
    expect(estimateE1rm(set({ weightKg: 100, reps: 5 }))).toEqual({ e1rmKg: epley(100, 5), method: "epley" });
    expect(epley(100, 5)).toBeCloseTo(116.667, 3);
    expect(estimateE1rm(set({ weightKg: 100, reps: 5, rpe: 5 }))?.method).toBe("epley");
  });

  it("counts failure sets", () => {
    expect(estimateE1rm(set({ setType: "failure" }))?.method).toBe("epley");
  });

  it("ignores warmups, dropsets and unusable sets", () => {
    expect(estimateE1rm(set({ setType: "warmup" }))).toBeNull();
    expect(estimateE1rm(set({ setType: "dropset" }))).toBeNull();
    expect(estimateE1rm(set({ reps: 11 }))).toBeNull();
    expect(estimateE1rm(set({ reps: 0 }))).toBeNull();
    expect(estimateE1rm(set({ reps: null }))).toBeNull();
    expect(estimateE1rm(set({ weightKg: null }))).toBeNull();
    expect(estimateE1rm(set({ weightKg: 0 }))).toBeNull();
  });

  it("accepts the 10-rep boundary", () => {
    expect(estimateE1rm(set({ reps: 10 }))?.method).toBe("epley");
  });
});
