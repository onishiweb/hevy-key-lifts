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
  /** Heaviest single (1 rep, working set) of this exercise that day, or null. Lets real singles override older estimates. */
  topSingleKg: number | null;
};

export function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** Calendar day ("YYYY-MM-DD") of an instant in an IANA time zone. */
export function dayIn(d: Date, timeZone: string): string {
  let f = dayFormats.get(timeZone);
  if (!f) {
    // en-CA formats dates as YYYY-MM-DD.
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFormats.set(timeZone, f);
  }
  return f.format(d);
}

/** The day a set counts on: precomputed in the user's time zone, else its UTC day. */
export function setDay(set: { performedAt: Date; day?: string }): string {
  return set.day ?? utcDay(set.performedAt);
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
  const topSingle = new Map<string, number>();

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

    const date = setDay(set);
    const key =
      c.kind === "competition"
        ? `${date}|${c.lift}|competition`
        : `${date}|${c.lift}|variation|${set.exerciseTemplateId}`;
    if (set.reps === 1 && (topSingle.get(key) ?? 0) < set.weightKg!) topSingle.set(key, set.weightKg!);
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
      topSingleKg: null,
    });
  }
  for (const [key, kg] of topSingle) {
    const row = best.get(key);
    if (row) row.topSingleKg = kg;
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

    const date = setDay(set);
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

/** Heaviest competition single per lift per day (any RPE): the "actual" marks on the chart. */
export function dailySingles<L extends string>(
  sets: readonly LoggedSet[],
  discipline: Discipline<L>,
  overrides?: ReadonlyMap<string, MappingOverride<L>>,
): BestSingle<L>[] {
  const classification = new Map<string, ReturnType<typeof classifyExercise<L>>>();
  const best = new Map<string, BestSingle<L>>();
  for (const set of sets) {
    if (set.reps !== 1 || set.weightKg === null || !(set.weightKg > 0)) continue;
    if (set.setType === "warmup" || set.setType === "dropset") continue;
    let c = classification.get(set.exerciseTemplateId);
    if (!c) {
      c = classifyExercise({ templateId: set.exerciseTemplateId, title: set.exerciseTitle }, discipline, overrides);
      classification.set(set.exerciseTemplateId, c);
    }
    if (c.lift === null || c.kind !== "competition") continue;
    const date = setDay(set);
    const key = `${date}|${c.lift}`;
    const current = best.get(key);
    if (current && current.weightKg >= set.weightKg) continue;
    best.set(key, {
      lift: c.lift,
      date,
      weightKg: set.weightKg,
      rpe: set.rpe,
      exerciseTemplateId: set.exerciseTemplateId,
      exerciseTitle: set.exerciseTitle,
    });
  }
  return [...best.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export type PrEvent<L extends string> = {
  date: string;
  lift: L;
  type: "e1rm" | "single";
  kg: number;
  /** Previous best in the same series, or null for the first ever. */
  previousKg: number | null;
};

/**
 * Chronological PR events: a competition e1RM above every earlier day, or a
 * single heavier than every earlier single. The first entry in each series
 * is not a PR (there was nothing to beat).
 */
export function prEvents<L extends string>(
  daily: readonly DailyBest<L>[],
  singles: readonly BestSingle<L>[],
): PrEvent<L>[] {
  const events: PrEvent<L>[] = [];
  const topE1rm = new Map<L, number>();
  for (const r of daily) {
    if (r.kind !== "competition") continue;
    const prev = topE1rm.get(r.lift);
    if (prev === undefined) topE1rm.set(r.lift, r.e1rmKg);
    else if (r.e1rmKg > prev) {
      events.push({ date: r.date, lift: r.lift, type: "e1rm", kg: r.e1rmKg, previousKg: prev });
      topE1rm.set(r.lift, r.e1rmKg);
    }
  }
  const topSingle = new Map<L, number>();
  for (const s of singles) {
    const prev = topSingle.get(s.lift);
    if (prev === undefined) topSingle.set(s.lift, s.weightKg);
    else if (s.weightKg > prev) {
      events.push({ date: s.date, lift: s.lift, type: "single", kg: s.weightKg, previousKg: prev });
      topSingle.set(s.lift, s.weightKg);
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === "single" ? -1 : 1));
}
