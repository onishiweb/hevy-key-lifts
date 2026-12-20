import { classifyExercise, type MappingOverride } from "./classifier";
import { estimateE1rm } from "./e1rm";
import type { Discipline, E1rmMethod, LoggedSet } from "./types";

/** The best set of one day, for one lift (competition) or one variation template. */
export type DailyBest<L extends string> = {
  /** UTC calendar day of the workout start, "YYYY-MM-DD". */
  date: string;
  lift: L;
  kind: "competition" | "variation";
  /** For variations, the template; for competition, the template of the best set. */
  exerciseTemplateId: string;
  exerciseTitle: string;
  e1rmKg: number;
  method: E1rmMethod;
  // The set that produced it, so every number traces back to a logged set.
  weightKg: number;
  reps: number;
  rpe: number | null;
};

export function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Per-day best e1RM, split into competition (one series per lift, combining
 * e.g. sumo and conventional) and variations (one series per template).
 * Variations never feed the competition series. Sorted by date, then lift,
 * competition first.
 */
export function dailyBests<L extends string>(
  sets: readonly LoggedSet[],
  discipline: Discipline<L>,
  overrides?: ReadonlyMap<string, MappingOverride<L>>,
): DailyBest<L>[] {
  const classification = new Map<string, ReturnType<typeof classifyExercise<L>>>();
  const best = new Map<string, DailyBest<L>>();

  for (const set of sets) {
    let c = classification.get(set.exerciseTemplateId);
    if (!c) {
      c = classifyExercise(
        { templateId: set.exerciseTemplateId, title: set.exerciseTitle },
        discipline,
        overrides,
      );
      classification.set(set.exerciseTemplateId, c);
    }
    if (c.lift === null || c.kind === "ignore") continue;

    const estimate = estimateE1rm(set);
    if (!estimate) continue;

    const date = utcDay(set.performedAt);
    const key =
      c.kind === "competition"
        ? `${date}|${c.lift}|competition`
        : `${date}|${c.lift}|variation|${set.exerciseTemplateId}`;
    const current = best.get(key);
    if (current && current.e1rmKg >= estimate.e1rmKg) continue;

    best.set(key, {
      date,
      lift: c.lift,
      kind: c.kind,
      exerciseTemplateId: set.exerciseTemplateId,
      exerciseTitle: set.exerciseTitle,
      e1rmKg: estimate.e1rmKg,
      method: estimate.method,
      weightKg: set.weightKg!,
      reps: set.reps!,
      rpe: set.rpe,
    });
  }

  const liftOrder = new Map(discipline.lifts.map((l, i) => [l, i]));
  return [...best.values()].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      liftOrder.get(a.lift)! - liftOrder.get(b.lift)! ||
      (a.kind === b.kind ? 0 : a.kind === "competition" ? -1 : 1) ||
      a.exerciseTitle.localeCompare(b.exerciseTitle),
  );
}

/** Mark each day where the competition series beats every earlier day. */
export function withRunningPr<L extends string>(
  rows: readonly DailyBest<L>[],
): (DailyBest<L> & { isPr: boolean })[] {
  const top = new Map<string, number>();
  return rows.map((row) => {
    const key = `${row.lift}|${row.kind}|${row.kind === "variation" ? row.exerciseTemplateId : ""}`;
    const previous = top.get(key) ?? 0;
    const isPr = row.e1rmKg > previous;
    if (isPr) top.set(key, row.e1rmKg);
    return { ...row, isPr };
  });
}

/** The heaviest single actually lifted on a competition lift (not an estimate). */
export type BestSingle<L extends string> = {
  lift: L;
  date: string;
  weightKg: number;
  /** Logged RPE, if any. A single at RPE 8 still counts as achieved. */
  rpe: number | null;
  exerciseTemplateId: string;
  exerciseTitle: string;
};

/**
 * Heaviest completed 1-rep competition set per lift. Warmups and dropsets are
 * excluded; failure sets count (in Hevy "failure" means taken to failure, not
 * missed). Ties go to the most recent.
 */
export function bestSingles<L extends string>(
  sets: readonly LoggedSet[],
  discipline: Discipline<L>,
  overrides?: ReadonlyMap<string, MappingOverride<L>>,
): Partial<Record<L, BestSingle<L>>> {
  const classification = new Map<string, ReturnType<typeof classifyExercise<L>>>();
  const best: Partial<Record<L, BestSingle<L>>> = {};

  for (const set of sets) {
    if (set.reps !== 1 || set.weightKg === null || !(set.weightKg > 0)) continue;
    if (set.setType === "warmup" || set.setType === "dropset") continue;

    let c = classification.get(set.exerciseTemplateId);
    if (!c) {
      c = classifyExercise({ templateId: set.exerciseTemplateId, title: set.exerciseTitle }, discipline, overrides);
      classification.set(set.exerciseTemplateId, c);
    }
    if (c.lift === null || c.kind !== "competition") continue;

    const date = utcDay(set.performedAt);
    const current = best[c.lift];
    if (current && (current.weightKg > set.weightKg || (current.weightKg === set.weightKg && current.date >= date))) {
      continue;
    }
    best[c.lift] = {
      lift: c.lift,
      date,
      weightKg: set.weightKg,
      rpe: set.rpe,
      exerciseTemplateId: set.exerciseTemplateId,
      exerciseTitle: set.exerciseTitle,
    };
  }
  return best;
}
