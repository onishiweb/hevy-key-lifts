// Everything Key Lifts knows about powerlifting lifts. Template ids and
// decisions are documented in docs/hevy-api.md ("Stock exercise templates").
import type { Discipline, StockTemplateRule } from "~/domain/types";

export const LIFTS = ["squat", "bench", "deadlift"] as const;
export type Lift = (typeof LIFTS)[number];

const competition = (lift: Lift, title: string): StockTemplateRule<Lift> => ({ lift, kind: "competition", title });
const variation = (lift: Lift, title: string): StockTemplateRule<Lift> => ({ lift, kind: "variation", title });
const ignore = (title: string): StockTemplateRule<Lift> => ({ lift: null, kind: "ignore", title });

/**
 * Hevy stock templates that matter for powerlifting. Any stock id NOT listed
 * here is ignored. Names alone are too noisy for the stock catalogue (goblet,
 * split and hack squats…), so stock templates never go through name matching.
 */
export const STOCK_TEMPLATES: Readonly<Record<string, StockTemplateRule<Lift>>> = {
  // Competition lifts
  D04AC939: competition("squat", "Squat (Barbell)"),
  "79D0BB3A": competition("bench", "Bench Press (Barbell)"),
  C6272009: competition("deadlift", "Deadlift (Barbell)"),
  D20D7BBE: competition("deadlift", "Sumo Deadlift"), // sumo and conventional both count

  // Squat variations
  "1283BBA6": variation("squat", "Full Squat"), // same movement as Squat (Barbell); user can promote it in Settings
  CE1054CE: variation("squat", "Pause Squat (Barbell)"),
  "38FC1AB9": variation("squat", "Box Squat (Barbell)"),
  "5046D0A9": variation("squat", "Front Squat"),
  "40C6A9FC": variation("squat", "Zercher Squat"),
  "6622E5A0": variation("squat", "Sumo Squat (Barbell)"),

  // Bench variations
  "35B51B87": variation("bench", "Bench Press - Close Grip (Barbell)"),
  E644F828: variation("bench", "Bench Press - Wide Grip (Barbell)"),
  "867AC3B6": variation("bench", "Feet Up Bench Press (Barbell)"),
  "50DFDFAB": variation("bench", "Incline Bench Press (Barbell)"),
  DA0F0470: variation("bench", "Decline Bench Press (Barbell)"),

  // Deadlift variations
  "2B4B7310": variation("deadlift", "Romanian Deadlift (Barbell)"),
  "2A48E443": variation("deadlift", "Straight Leg Deadlift"),
  B923B230: variation("deadlift", "Deadlift (Trap bar)"),

  // Explicitly not a deadlift variation (decided 2026-12-20)
  "4180C405": ignore("Good Morning (Barbell)"),
};

// ── Custom-exercise name rules ──────────────────────────────────────────────
// Custom exercises (pause bench, pin press, deficit pulls…) have user-chosen
// names. Rules, in order:
//   1. Anything with a deny word is ignored (not a barbell S/B/D movement).
//   2. Exactly one base lift must match, otherwise it's ignored as ambiguous.
//   3. Only base words plus "neutral" words means competition; any other word
//      (a modifier like pause, pin, tempo, deficit) means variation.

const DENY = new Set([
  "goblet", "split", "bulgarian", "hack", "pistol", "jump", "jumping", "bosu",
  "sissy", "belt", "hold", "isometric", "wall", "air", "bodyweight", "dumbbell",
  "dumbbells", "dumbell", "db", "kettlebell", "kb", "machine", "smith", "cable",
  "band", "landmine", "single", "step", "dip", "dips", "row", "thrust",
  "ez", "plate", "overhead", "lateral", "cossack", "cyclist", "heel",
]);

const BASE: Record<Lift, RegExp> = {
  squat: /\b(squats?|ssb|safety bar)\b/,
  bench: /\b(bench|spoto|larsen|pin press|board press|floor press)\b/,
  deadlift: /\b(deadlifts?|dl|rdl|sldl|(block|rack|deficit|snatch grip) pulls?)\b/,
};

/** Words that don't change which lift or kind it is. */
const NEUTRAL: Record<Lift, Set<string>> = {
  squat: new Set(["squat", "squats", "barbell", "bb", "back", "low", "bar", "comp", "competition", "regular", "standard"]),
  bench: new Set(["bench", "press", "barbell", "bb", "flat", "comp", "competition", "regular", "standard"]),
  deadlift: new Set(["deadlift", "deadlifts", "barbell", "bb", "conventional", "conv", "sumo", "comp", "competition", "regular", "standard"]),
};

export function normaliseName(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function classifyCustomName(title: string): { lift: Lift; kind: "competition" | "variation" } | null {
  const name = normaliseName(title);
  const words = name.split(" ").filter(Boolean);
  if (words.length === 0 || words.some((w) => DENY.has(w))) return null;

  const matches = LIFTS.filter((lift) => BASE[lift].test(name));
  if (matches.length !== 1) return null;
  const lift = matches[0]!;

  const isCompetition = words.every((w) => NEUTRAL[lift].has(w));
  return { lift, kind: isCompetition ? "competition" : "variation" };
}

export const powerlifting: Discipline<Lift> = {
  id: "powerlifting",
  lifts: LIFTS,
  stockTemplates: STOCK_TEMPLATES,
  classifyCustomName,
};

// ── IPF GL points ───────────────────────────────────────────────────────────
// Source: IPF, "The IPF GL Coefficients for Relative Scoring" (May 2020), Table 1.
// https://www.powerlifting.sport/fileadmin/ipf/data/ipf-formula/IPF_GL_Coefficients-2020.pdf
//   coefficient = 100 / (A − B·e^(−C·Bwt)), rounded to 6 dp
//   points      = coefficient × result, rounded to 6 dp
// Valid for Bwt ≥ 40 kg (men) / ≥ 35 kg (women).

export type Sex = "m" | "f";
export type Equipment = "raw" | "equipped";
export type GlEvent = "total" | "bench";

type GlConstants = { A: number; B: number; C: number };

export const IPF_GL: Record<Sex, Record<Equipment, Record<GlEvent, GlConstants>>> = {
  m: {
    equipped: {
      total: { A: 1236.25115, B: 1449.21864, C: 0.01644 },
      bench: { A: 381.22073, B: 733.79378, C: 0.02398 },
    },
    raw: {
      total: { A: 1199.72839, B: 1025.18162, C: 0.00921 },
      bench: { A: 320.98041, B: 281.40258, C: 0.01008 },
    },
  },
  f: {
    equipped: {
      total: { A: 758.63878, B: 949.31382, C: 0.02435 },
      bench: { A: 221.82209, B: 357.00377, C: 0.02937 },
    },
    raw: {
      total: { A: 610.32796, B: 1045.59282, C: 0.03048 },
      bench: { A: 142.40398, B: 442.52671, C: 0.04724 },
    },
  },
};

const GL_MIN_BODYWEIGHT_KG: Record<Sex, number> = { m: 40, f: 35 };

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function ipfGlCoefficient(
  bodyweightKg: number,
  sex: Sex,
  equipment: Equipment,
  event: GlEvent = "total",
): number | null {
  if (!(bodyweightKg >= GL_MIN_BODYWEIGHT_KG[sex])) return null;
  const { A, B, C } = IPF_GL[sex][equipment][event];
  return round6(100 / (A - B * Math.exp(-C * bodyweightKg)));
}

/**
 * IPF GL points for a result (kg). Null when a score would mislead: no
 * result, or a bodyweight outside the formula's range.
 */
export function ipfGlPoints(
  resultKg: number,
  bodyweightKg: number,
  sex: Sex,
  equipment: Equipment,
  event: GlEvent = "total",
): number | null {
  if (!(resultKg > 0)) return null;
  const coefficient = ipfGlCoefficient(bodyweightKg, sex, equipment, event);
  return coefficient === null ? null : round6(coefficient * resultKg);
}

// ── DOTS ────────────────────────────────────────────────────────────────────
// Source: OpenPowerlifting, crates/coefficients/src/dots.rs
// https://gitlab.com/openpowerlifting/opl-data/-/raw/main/crates/coefficients/src/dots.rs
//   points = total × 500 / (A·bw⁴ + B·bw³ + C·bw² + D·bw + E)
// Bodyweight is clamped (men 40–210 kg, women 40–150 kg). Same for raw and equipped.

const DOTS: Record<Sex, { coeffs: readonly [number, number, number, number, number]; min: number; max: number }> = {
  m: { coeffs: [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076], min: 40, max: 210 },
  f: { coeffs: [-0.0000010706, 0.0005158568, -0.1126655495, 13.6175032, -57.96288], min: 40, max: 150 },
};

export function dotsPoints(totalKg: number, bodyweightKg: number, sex: Sex): number | null {
  if (!(totalKg > 0) || !(bodyweightKg > 0)) return null;
  const { coeffs: [a, b, c, d, e], min, max } = DOTS[sex];
  const x = Math.min(Math.max(bodyweightKg, min), max);
  return (totalKg * 500) / (a * x ** 4 + b * x ** 3 + c * x ** 2 + d * x + e);
}

export type ScoreKind = "gl" | "dots";
export const SCORE_LABEL: Record<ScoreKind, string> = { gl: "GL", dots: "DOTS" };

/** The user's chosen score for a total. Null when it would mislead (no total / bodyweight out of range). */
export function scoreTotal(
  kind: ScoreKind,
  totalKg: number,
  bodyweightKg: number,
  sex: Sex,
  equipment: Equipment,
): number | null {
  return kind === "dots" ? dotsPoints(totalKg, bodyweightKg, sex) : ipfGlPoints(totalKg, bodyweightKg, sex, equipment);
}
