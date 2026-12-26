import type { BestSingle, DailyBest } from "./history";

/** PLAN: "Total = best recent e1RM per lift. Default rolling window: 8 weeks." */
export const DEFAULT_WINDOW_DAYS = 56;

const DAY_MS = 86_400_000;
const dayNumber = (isoDate: string) => Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS);

/**
 * A competition single at least this share of the max going into its day
 * replaces older estimates: a real heavy lift is better evidence than an
 * earlier high-rep estimate. Light technique singles (below it) don't.
 */
export const SINGLE_RESET_SHARE = 0.9;

type RollingRow<T> = { day: number; e1rm: number; topSingleKg: number | null; row: T };

/**
 * The best row as of `asOfDay`: highest e1RM among sessions in the window
 * (asOf − window, asOf], where a heavy single restarts the window at its day.
 * `rows` must be sorted by day.
 */
export function bestAsOf<T>(rows: readonly RollingRow<T>[], asOfDay: number, windowDays: number): RollingRow<T> | null {
  let best: RollingRow<T> | null = null;
  for (const r of rows) {
    if (r.day > asOfDay) break;
    if (r.day <= asOfDay - windowDays) continue;
    if (best && r.topSingleKg !== null && r.topSingleKg >= SINGLE_RESET_SHARE * best.e1rm) best = null;
    if (!best || r.e1rm >= best.e1rm) best = r;
  }
  return best;
}

function rollingRows<L extends string>(rows: readonly DailyBest<L>[], lift: L): RollingRow<DailyBest<L>>[] {
  return rows
    .filter((r) => r.kind === "competition" && r.lift === lift)
    .map((r) => ({ day: dayNumber(r.date), e1rm: r.e1rmKg, topSingleKg: r.topSingleKg, row: r }))
    .sort((a, b) => a.day - b.day);
}

/**
 * Current max per lift as of `asOf`: best competition e1RM in the trailing
 * window, with heavy singles overriding older estimates (see bestAsOf).
 * Lifts with nothing in the window are absent.
 */
export function currentBests<L extends string>(
  rows: readonly DailyBest<L>[],
  asOf: string,
  windowDays = DEFAULT_WINDOW_DAYS,
): Partial<Record<L, DailyBest<L>>> {
  const best: Partial<Record<L, DailyBest<L>>> = {};
  for (const lift of new Set(rows.map((r) => r.lift))) {
    const found = bestAsOf(rollingRows(rows, lift), dayNumber(asOf), windowDays);
    if (found) best[lift] = found.row;
  }
  return best;
}

/** Current max (kg) for one lift as of a day number, same rule as currentBests. */
export function maxAsOf<L extends string>(rows: readonly DailyBest<L>[], lift: L, asOfDay: number, windowDays = DEFAULT_WINDOW_DAYS): number | null {
  return bestAsOf(rollingRows(rows, lift), asOfDay, windowDays)?.e1rm ?? null;
}

/** Sum of a value per lift, or null unless every lift has one (a total needs all three). */
export function totalOf<L extends string>(
  lifts: readonly L[],
  valueByLift: Partial<Record<L, number>>,
): number | null {
  let sum = 0;
  for (const lift of lifts) {
    const v = valueByLift[lift];
    if (v === undefined || !Number.isFinite(v)) return null;
    sum += v;
  }
  return sum;
}

export type BodyweightEntry = { date: string; kg: number };

/** Bodyweight logged nearest to `date`. Ties go to the earlier entry (known at the time). */
export function nearestBodyweight(
  entries: readonly BodyweightEntry[],
  date: string,
): BodyweightEntry | null {
  const target = dayNumber(date);
  let best: BodyweightEntry | null = null;
  let bestGap = Infinity;
  for (const e of entries) {
    const d = dayNumber(e.date);
    const gap = Math.abs(d - target);
    if (gap < bestGap || (gap === bestGap && best !== null && d < dayNumber(best.date))) {
      best = e;
      bestGap = gap;
    }
  }
  return best;
}

export type LiftSeriesPoint = {
  /** A day this lift was trained (competition sets). */
  date: string;
  /** The line's value: current max as of this session (estimated), or best single to date (actual). */
  kg: number;
  /** This session's own best (may be below `kg`). */
  sessionKg: number;
  /**
   * More than one window has passed since the previous session of this lift,
   * so the line can't honestly continue: the chart bridges it as a break.
   */
  breakBefore: boolean;
  /** Days since the previous session of this lift (null for the first). */
  daysSincePrevious: number | null;
};

type Session = { date: string; e1rm: number; topSingleKg?: number | null };

/**
 * Rolling series over one exercise's sessions: each point is the current max
 * as of that session (bestAsOf). The line ends at the last session. Breaks
 * longer than the window are flagged.
 */
export function rollingSeries(sessionsIn: readonly Session[], windowDays = DEFAULT_WINDOW_DAYS): LiftSeriesPoint[] {
  const sessions = sessionsIn
    .map((s) => ({ date: s.date, day: dayNumber(s.date), e1rm: s.e1rm, topSingleKg: s.topSingleKg ?? null, row: null }))
    .sort((a, b) => a.day - b.day);
  return sessions.map((s, i) => {
    const prev = i > 0 ? sessions[i - 1]! : null;
    const gap = prev ? s.day - prev.day : null;
    return {
      date: s.date,
      kg: bestAsOf(sessions, s.day, windowDays)!.e1rm,
      sessionKg: s.e1rm,
      breakBefore: gap !== null && gap > windowDays,
      daysSincePrevious: gap,
    };
  });
}

/**
 * Chart series per lift, sampled only on days that lift was trained: the line
 * changes when you do the lift, never because another lift's session moved an
 * old set out of the window. Values use the same rule as the totals.
 */
export function liftSeries<L extends string>(
  rows: readonly DailyBest<L>[],
  lifts: readonly L[],
  windowDays = DEFAULT_WINDOW_DAYS,
): Record<L, LiftSeriesPoint[]> {
  const out = {} as Record<L, LiftSeriesPoint[]>;
  for (const lift of lifts) {
    const sessions = rows
      .filter((r) => r.kind === "competition" && r.lift === lift)
      .map((r) => ({ date: r.date, e1rm: r.e1rmKg, topSingleKg: r.topSingleKg }));
    out[lift] = rollingSeries(sessions, windowDays);
  }
  return out;
}

/**
 * "Actual" chart series per lift: the heaviest single lifted up to each day a
 * single was done. All time, not windowed, so each line ends on the lift's best
 * single and matches the actual total. A lift you've made doesn't expire, so
 * there are no breaks.
 */
export function bestSingleSeries<L extends string>(
  singles: readonly BestSingle<L>[],
  lifts: readonly L[],
): Record<L, LiftSeriesPoint[]> {
  const out = {} as Record<L, LiftSeriesPoint[]>;
  for (const lift of lifts) {
    const sorted = singles.filter((s) => s.lift === lift).sort((a, b) => a.date.localeCompare(b.date));
    let best = 0;
    out[lift] = sorted.map((s, i) => {
      best = Math.max(best, s.weightKg);
      return {
        date: s.date,
        kg: best,
        sessionKg: s.weightKg,
        breakBefore: false,
        daysSincePrevious: i > 0 ? dayNumber(s.date) - dayNumber(sorted[i - 1]!.date) : null,
      };
    });
  }
  return out;
}

export type VariationSummary = {
  exerciseTemplateId: string;
  exerciseTitle: string;
  sessions: number;
  sessionsInWindow: number;
  firstDate: string;
  lastDate: string;
  /** All-time best e1RM and the day it came from. */
  bestKg: number;
  bestDate: string;
  /** Best e1RM in the window ending `asOf`, or null if not done in the window. */
  recentBestKg: number | null;
  /** recentBestKg as a share of the competition lift's current max (0–1+), when both exist. */
  ofCompetition: number | null;
  series: LiftSeriesPoint[];
};

/**
 * One summary per variation template of a lift, most-trained first. Each has
 * its own rolling series (not carried to asOf: a variation has no "current
 * max" headline to match).
 */
export function variationSummaries<L extends string>(
  rows: readonly DailyBest<L>[],
  lift: L,
  asOf: string,
  competitionCurrentKg: number | null,
  windowDays = DEFAULT_WINDOW_DAYS,
): VariationSummary[] {
  const end = dayNumber(asOf);
  const byTemplate = new Map<string, DailyBest<L>[]>();
  for (const r of rows) {
    if (r.lift !== lift || r.kind !== "variation") continue;
    byTemplate.set(r.exerciseTemplateId, [...(byTemplate.get(r.exerciseTemplateId) ?? []), r]);
  }
  const out: VariationSummary[] = [];
  for (const [id, list] of byTemplate) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const best = sorted.reduce((a, b) => (b.e1rmKg > a.e1rmKg ? b : a));
    const recent = sorted.filter((r) => dayNumber(r.date) > end - windowDays && dayNumber(r.date) <= end);
    const recentBestKg = recent.length ? Math.max(...recent.map((r) => r.e1rmKg)) : null;
    out.push({
      exerciseTemplateId: id,
      exerciseTitle: sorted.at(-1)!.exerciseTitle,
      sessions: sorted.length,
      sessionsInWindow: recent.length,
      firstDate: sorted[0]!.date,
      lastDate: sorted.at(-1)!.date,
      bestKg: best.e1rmKg,
      bestDate: best.date,
      recentBestKg,
      ofCompetition:
        recentBestKg !== null && competitionCurrentKg !== null && competitionCurrentKg > 0
          ? recentBestKg / competitionCurrentKg
          : null,
      series: rollingSeries(sorted.map((r) => ({ date: r.date, e1rm: r.e1rmKg })), windowDays),
    });
  }
  return out.sort((a, b) => b.sessions - a.sessions || a.exerciseTitle.localeCompare(b.exerciseTitle));
}
