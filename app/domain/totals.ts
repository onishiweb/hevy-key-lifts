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

export type TrendPoint<L extends string> = {
  date: string;
  /** Rolling-window best e1RM per lift as of this date; null when the lift has no data in the window. */
  values: Record<L, number | null>;
};

/**
 * "Current e1RM" over time: for every training day (any lift), each lift's
 * best competition e1RM in the trailing window. This is the same definition
 * the total uses, so the chart and the headline numbers always agree.
 */
export function trendSeries<L extends string>(
  rows: readonly DailyBest<L>[],
  lifts: readonly L[],
  windowDays = DEFAULT_WINDOW_DAYS,
): TrendPoint<L>[] {
  const competition = rows.filter((r) => r.kind === "competition");
  const dates = [...new Set(competition.map((r) => r.date))].sort();
  const byLift = new Map<L, { day: number; e1rm: number }[]>(lifts.map((l) => [l, []]));
  for (const r of competition) byLift.get(r.lift)?.push({ day: dayNumber(r.date), e1rm: r.e1rmKg });
  for (const list of byLift.values()) list.sort((a, b) => a.day - b.day);

  return dates.map((date) => {
    const end = dayNumber(date);
    const start = end - windowDays;
    const values = {} as Record<L, number | null>;
    for (const lift of lifts) {
      let max: number | null = null;
      for (const p of byLift.get(lift) ?? []) {
        if (p.day > end) break;
        if (p.day > start && (max === null || p.e1rm > max)) max = p.e1rm;
      }
      values[lift] = max;
    }
    return { date, values };
  });
}
