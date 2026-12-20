import type { DailyBest } from "./history";

/** PLAN: "Total = best recent e1RM per lift. Default rolling window: 8 weeks." */
export const DEFAULT_WINDOW_DAYS = 56;

const DAY_MS = 86_400_000;
const dayNumber = (isoDate: string) => Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS);

/**
 * Best competition e1RM per lift within the window ending on `asOf` (inclusive),
 * i.e. the days (asOf − window, asOf]. Lifts with nothing in the window are absent.
 */
export function currentBests<L extends string>(
  rows: readonly DailyBest<L>[],
  asOf: string,
  windowDays = DEFAULT_WINDOW_DAYS,
): Partial<Record<L, DailyBest<L>>> {
  const end = dayNumber(asOf);
  const start = end - windowDays;
  const best: Partial<Record<L, DailyBest<L>>> = {};
  for (const row of rows) {
    if (row.kind !== "competition") continue;
    const d = dayNumber(row.date);
    if (d <= start || d > end) continue;
    const current = best[row.lift];
    if (!current || row.e1rmKg > current.e1rmKg || (row.e1rmKg === current.e1rmKg && row.date > current.date)) {
      best[row.lift] = row;
    }
  }
  return best;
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
  /** Best competition e1RM in the trailing window as of this session. */
  e1rmKg: number;
  /** This session's own best e1RM (may be below the rolling best); null on the "today" point. */
  sessionE1rmKg: number | null;
  /** The extra point that carries the line to `asOf`, so its end matches the current max. */
  isAsOf: boolean;
  /**
   * More than one window has passed since the previous session of this lift,
   * so the line can't honestly continue: the chart bridges it as a break.
   */
  breakBefore: boolean;
  /** Days since the previous session of this lift (null for the first). */
  daysSincePrevious: number | null;
};

type Session = { date: string; e1rm: number };

/**
 * Rolling-window series over one exercise's sessions: each point is the best
 * e1RM in the trailing window as of that session. Breaks longer than the
 * window are flagged. With `asOf`, the line is carried to that date using the
 * same rule (if anything is still in the window).
 */
export function rollingSeries(
  sessionsIn: readonly Session[],
  windowDays = DEFAULT_WINDOW_DAYS,
  asOf?: string,
): LiftSeriesPoint[] {
  const sessions = sessionsIn
    .map((s) => ({ date: s.date, day: dayNumber(s.date), e1rm: s.e1rm }))
    .sort((a, b) => a.day - b.day);
  const points: LiftSeriesPoint[] = sessions.map((s, i) => {
    let best = s.e1rm;
    for (let j = i - 1; j >= 0 && sessions[j]!.day > s.day - windowDays; j--) {
      best = Math.max(best, sessions[j]!.e1rm);
    }
    const prev = i > 0 ? sessions[i - 1]! : null;
    const gap = prev ? s.day - prev.day : null;
    return {
      date: s.date,
      e1rmKg: best,
      sessionE1rmKg: s.e1rm,
      breakBefore: gap !== null && gap > windowDays,
      daysSincePrevious: gap,
      isAsOf: false,
    };
  });

  const last = sessions.at(-1);
  if (asOf && last && dayNumber(asOf) > last.day) {
    const end = dayNumber(asOf);
    const inWindow = sessions.filter((s) => s.day > end - windowDays);
    if (inWindow.length > 0) {
      points.push({
        date: asOf,
        e1rmKg: Math.max(...inWindow.map((s) => s.e1rm)),
        sessionE1rmKg: null,
        breakBefore: false,
        daysSincePrevious: end - last.day,
        isAsOf: true,
      });
    }
  }
  return points;
}

/**
 * Chart series per lift, sampled only on days that lift was trained: the line
 * changes when you do the lift, never because another lift's session moved an
 * old set out of the window. Each value uses the same rule as the total (best
 * e1RM in the trailing window), so the chart and headline numbers agree.
 */
export function liftSeries<L extends string>(
  rows: readonly DailyBest<L>[],
  lifts: readonly L[],
  windowDays = DEFAULT_WINDOW_DAYS,
  /** If given (ISO date after the last session), extend each line to it with that day's current max. */
  asOf?: string,
): Record<L, LiftSeriesPoint[]> {
  const out = {} as Record<L, LiftSeriesPoint[]>;
  for (const lift of lifts) {
    const sessions = rows
      .filter((r) => r.kind === "competition" && r.lift === lift)
      .map((r) => ({ date: r.date, e1rm: r.e1rmKg }));
    out[lift] = rollingSeries(sessions, windowDays, asOf);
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
