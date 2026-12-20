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
