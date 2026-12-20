import { classifyExercise, type MappingOverride } from "./classifier";
import { MAX_REPS_FOR_ESTIMATE } from "./e1rm";
import { utcDay, type DailyBest } from "./history";
import { DEFAULT_WINDOW_DAYS } from "./totals";
import type { Discipline, LoggedSet } from "./types";

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const isoDay = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

// ── Suggesting block boundaries ─────────────────────────────────────────────

export type TrainingDay = { date: string; routineIds: readonly (string | null)[] };

export type BlockReason = { kind: "first" } | { kind: "gap"; restDays: number } | { kind: "routines" };

export type SuggestedBlock = {
  startDate: string;
  /** Day before the next block; null for the last (current) block. */
  endDate: string | null;
  reason: BlockReason;
  sessions: number;
};

export const BLOCK_RULES = {
  /** PLAN: "a gap of ≥ 7 days". Seven full rest days, i.e. 8+ days between sessions. */
  minRestDays: 7,
  /** Routines in the window before vs after a day are compared to detect a program switch. */
  routineWindowDays: 21,
  /** A switch tolerates this share of next-window workouts still using old routines (strays). */
  maxCarryOverShare: 0.2,
  /** Don't split for a routine switch within this many days of the block start. */
  minDaysBeforeRoutineSplit: 14,
  /** Smaller blocks are a restart after a break: merge them into the following block. */
  minSessions: 4,
};

/**
 * Suggest training blocks from training days.
 *  - Split after 7+ rest days.
 *  - Split on a program switch: the day uses a routine not seen in the
 *    previous 3 weeks, and at most 20% of the next 3 weeks' workouts use a
 *    routine from the previous 3 weeks (so a one-off stray workout neither
 *    causes nor prevents a split).
 *  - A block with fewer than 4 sessions merges into the next one (a comeback
 *    fragment after a break), unless it's the last block.
 */
export function suggestBlocks(days: readonly TrainingDay[], rules = BLOCK_RULES): SuggestedBlock[] {
  const sorted = [...days]
    .map((d) => ({ date: d.date, day: dayNumber(d.date), routines: d.routineIds.filter((r): r is string => !!r) }))
    .sort((a, b) => a.day - b.day);
  if (sorted.length === 0) return [];

  const routinesBetween = (lo: number, hi: number) => {
    const out = new Set<string>();
    for (const d of sorted) if (d.day >= lo && d.day < hi) for (const r of d.routines) out.add(r);
    return out;
  };

  const starts: { index: number; reason: BlockReason }[] = [{ index: 0, reason: { kind: "first" } }];
  for (let i = 1; i < sorted.length; i++) {
    const d = sorted[i]!;
    const restDays = d.day - sorted[i - 1]!.day - 1;
    if (restDays >= rules.minRestDays) {
      starts.push({ index: i, reason: { kind: "gap", restDays } });
      continue;
    }
    if (d.routines.length === 0) continue;
    if (d.day - sorted[starts.at(-1)!.index]!.day < rules.minDaysBeforeRoutineSplit) continue;
    const before = routinesBetween(d.day - rules.routineWindowDays, d.day);
    if (before.size === 0 || d.routines.some((r) => before.has(r))) continue;
    const after = sorted.filter((x) => x.day >= d.day && x.day < d.day + rules.routineWindowDays && x.routines.length > 0);
    const carriedOver = after.filter((x) => x.routines.some((r) => before.has(r))).length;
    if (carriedOver / after.length > rules.maxCarryOverShare) continue;
    starts.push({ index: i, reason: { kind: "routines" } });
  }

  // Merge small blocks forward: drop the following boundary, keep this block's start and reason.
  for (let b = 0; b < starts.length - 1; ) {
    const size = starts[b + 1]!.index - starts[b]!.index;
    if (size < rules.minSessions) starts.splice(b + 1, 1);
    else b++;
  }

  return starts.map((s, b) => {
    const next = starts[b + 1];
    return {
      startDate: sorted[s.index]!.date,
      endDate: next ? isoDay(sorted[next.index]!.day - 1) : null,
      reason: s.reason,
      sessions: (next ? next.index : sorted.length) - s.index,
    };
  });
}

export function encodeReason(r: BlockReason): string {
  return r.kind === "gap" ? `gap:${r.restDays}` : r.kind;
}

export function decodeReason(s: string | null): BlockReason | null {
  if (!s) return null;
  if (s === "first" || s === "routines") return { kind: s };
  const m = /^gap:(\d+)$/.exec(s);
  return m ? { kind: "gap", restDays: Number(m[1]) } : null;
}

/** Each block ends the day before the next starts; the last is open-ended. */
export function blockEnds<T extends { startDate: string }>(blocks: readonly T[]): (T & { endDate: string | null })[] {
  const sorted = [...blocks].sort((a, b) => a.startDate.localeCompare(b.startDate));
  return sorted.map((b, i) => ({
    ...b,
    endDate: i + 1 < sorted.length ? isoDay(dayNumber(sorted[i + 1]!.startDate) - 1) : null,
  }));
}

// ── Per-block statistics ────────────────────────────────────────────────────

export type BlockLiftStats = {
  sessions: number;
  workingSets: number;
  hardSets: number;
  /** Σ weight × reps over working sets (kg). */
  tonnageKg: number;
  /** Best competition e1RM day inside the block. */
  top: DailyBest<string> | null;
  /** Current max going in: best e1RM in the window before the block starts. */
  startKg: number | null;
  /** Where startKg came from: the window before the block, or (if none) the block's first session. */
  startBasis: "before" | "first-session" | null;
  /**
   * Best e1RM within the block. Not the max on the last day: blocks often end
   * with a deload, so the last session understates what the block produced.
   */
  bestKg: number | null;
  /** bestKg − startKg: what the block added over the max going in. */
  changeKg: number | null;
  /** Mean of weight ÷ startKg over working sets (0–1+). */
  avgIntensity: number | null;
};

/**
 * Hard set: RPE ≥ 7 when logged; otherwise within 4 reps of failure,
 * estimated by inverting Epley against the current max on that day
 * (max reps ≈ 30 × (max ÷ weight − 1)). Sets over 10 reps without RPE are
 * not judged (Epley is unreliable there).
 */
export const HARD_SET_RPE = 7;
export const HARD_SET_RIR = 4;

export function isHardSet(set: { weightKg: number; reps: number; rpe: number | null }, currentMaxKg: number | null): boolean {
  if (set.rpe !== null) return set.rpe >= HARD_SET_RPE;
  if (currentMaxKg === null || set.reps > MAX_REPS_FOR_ESTIMATE || !(set.weightKg > 0)) return false;
  const repsInReserve = 30 * (currentMaxKg / set.weightKg - 1) - set.reps;
  return repsInReserve <= HARD_SET_RIR;
}

/** Best competition e1RM for a lift in the window (asOf − window, asOf]. */
function rollingBestAsOf<L extends string>(rows: readonly DailyBest<L>[], asOfDay: number, windowDays: number): number | null {
  let best: number | null = null;
  for (const r of rows) {
    const d = dayNumber(r.date);
    if (d > asOfDay - windowDays && d <= asOfDay && (best === null || r.e1rmKg > best)) best = r.e1rmKg;
  }
  return best;
}

/**
 * Per-lift stats for the block [startDate, endDate] (endDate null = up to asOf).
 * Only competition sets count; warmups and dropsets are not working sets.
 */
export function blockStats<L extends string>(
  block: { startDate: string; endDate: string | null },
  sets: readonly LoggedSet[],
  daily: readonly DailyBest<L>[],
  discipline: Discipline<L>,
  asOf: string,
  overrides?: ReadonlyMap<string, MappingOverride<L>>,
  windowDays = DEFAULT_WINDOW_DAYS,
): Record<L, BlockLiftStats> {
  const start = dayNumber(block.startDate);
  const end = dayNumber(block.endDate ?? asOf);
  const cache = new Map<string, ReturnType<typeof classifyExercise<L>>>();
  const out = {} as Record<L, BlockLiftStats>;

  for (const lift of discipline.lifts) {
    const liftRows = daily.filter((r) => r.lift === lift && r.kind === "competition");
    const inBlock = liftRows.filter((r) => dayNumber(r.date) >= start && dayNumber(r.date) <= end);
    const before = rollingBestAsOf(liftRows, start - 1, windowDays);
    const firstInBlock = [...inBlock].sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
    const startKg = before ?? firstInBlock?.e1rmKg ?? null;
    out[lift] = {
      sessions: inBlock.length,
      workingSets: 0,
      hardSets: 0,
      tonnageKg: 0,
      top: inBlock.reduce<DailyBest<L> | null>((a, r) => (!a || r.e1rmKg > a.e1rmKg ? r : a), null),
      startKg,
      startBasis: before !== null ? "before" : firstInBlock ? "first-session" : null,
      bestKg: inBlock.length ? Math.max(...inBlock.map((r) => r.e1rmKg)) : null,
      changeKg: null,
      avgIntensity: null,
    };
    const s = out[lift];
    if (s.startKg !== null && s.bestKg !== null) s.changeKg = s.bestKg - s.startKg;
  }

  const intensitySum = {} as Record<L, number>;
  const maxCache = new Map<string, number | null>();
  for (const set of sets) {
    const day = dayNumber(utcDay(set.performedAt));
    if (day < start || day > end) continue;
    if (set.setType === "warmup" || set.setType === "dropset") continue;
    if (set.weightKg === null || !(set.weightKg > 0) || set.reps === null || set.reps < 1) continue;
    let c = cache.get(set.exerciseTemplateId);
    if (!c) {
      c = classifyExercise({ templateId: set.exerciseTemplateId, title: set.exerciseTitle }, discipline, overrides);
      cache.set(set.exerciseTemplateId, c);
    }
    if (c.lift === null || c.kind !== "competition") continue;
    const s = out[c.lift];
    s.workingSets += 1;
    s.tonnageKg += set.weightKg * set.reps;
    if (s.startKg) intensitySum[c.lift] = (intensitySum[c.lift] ?? 0) + set.weightKg / s.startKg;
    const key = `${c.lift}|${day}`;
    if (!maxCache.has(key)) {
      maxCache.set(key, rollingBestAsOf(daily.filter((r) => r.lift === c.lift && r.kind === "competition"), day, windowDays));
    }
    if (isHardSet({ weightKg: set.weightKg, reps: set.reps, rpe: set.rpe }, maxCache.get(key) ?? null)) s.hardSets += 1;
  }
  for (const lift of discipline.lifts) {
    const s = out[lift];
    s.avgIntensity = s.workingSets > 0 && intensitySum[lift] !== undefined ? intensitySum[lift] / s.workingSets : null;
  }
  return out;
}
