import type { E1rmMethod } from "./types";

/** Above this many reps, estimates get unreliable, so the set is ignored. */
export const MAX_REPS_FOR_ESTIMATE = 10;

/**
 * Tuchscherer / RTS RPE chart as %1RM, indexed by "reps to failure equivalent":
 *   x = reps + (10 - rpe)
 * Every cell of the classic 1–10 rep × RPE 6–10 table sits on this one curve
 * (e.g. 3 @ RPE 8 = 5 @ RPE 10 = 86.3%), from x = 1 up to x = 14 in half steps.
 */
const RPE_CURVE: readonly number[] = [
  100, 97.8, 95.5, 93.9, 92.2, 90.7, 89.2, 87.8, 86.3, 85.0, 83.7, 82.4, 81.1,
  79.9, 78.6, 77.4, 76.2, 75.1, 73.9, 72.3, 70.7, 69.4, 68.0, 66.7, 65.3, 64.0,
  62.6,
];

export const RPE_MIN = 6;
export const RPE_MAX = 10;

/** % of 1RM for `reps` at `rpe`, or null if outside the chart (reps 1–10, RPE 6–10 in 0.5 steps). */
export function rpePercent(reps: number, rpe: number): number | null {
  if (!Number.isInteger(reps) || reps < 1 || reps > MAX_REPS_FOR_ESTIMATE) return null;
  if (rpe < RPE_MIN || rpe > RPE_MAX || !Number.isInteger(rpe * 2)) return null;
  const index = (reps + (RPE_MAX - rpe) - 1) * 2;
  return RPE_CURVE[index] ?? null;
}

export function epley(weightKg: number, reps: number): number {
  return weightKg * (1 + reps / 30);
}

export type E1rmEstimate = { e1rmKg: number; method: E1rmMethod };

export type E1rmInput = {
  setType: string;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
};

/**
 * Estimated 1RM for one set, or null if the set shouldn't produce one.
 * - Warmups and dropsets are ignored. Failure sets count.
 * - Needs a positive weight and 1–10 reps.
 * - 1 rep with no RPE is an `actual` single.
 * - RPE on the chart uses the RPE table; otherwise Epley.
 */
export function estimateE1rm(set: E1rmInput): E1rmEstimate | null {
  if (set.setType === "warmup" || set.setType === "dropset") return null;
  const { weightKg, reps, rpe } = set;
  if (weightKg === null || !(weightKg > 0)) return null;
  if (reps === null || !Number.isInteger(reps) || reps < 1 || reps > MAX_REPS_FOR_ESTIMATE) {
    return null;
  }

  if (rpe !== null) {
    const pct = rpePercent(reps, rpe);
    if (pct !== null) return { e1rmKg: weightKg / (pct / 100), method: "rpe" };
  }
  if (reps === 1 && rpe === null) return { e1rmKg: weightKg, method: "actual" };
  return { e1rmKg: epley(weightKg, reps), method: "epley" };
}
