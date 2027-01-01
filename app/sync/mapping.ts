// Pure mapping from Hevy responses to DB rows. All weights stay in kg.
import type { HevyBodyMeasurement, HevyWorkout, HevyWorkoutEvent } from "~/hevy/types";

export type WorkoutRow = {
  id: string;
  userId: string;
  startedAt: Date;
  endedAt: Date | null;
  title: string | null;
  routineId: string | null;
  updatedAt: Date;
  raw: HevyWorkout;
};

export type SetRow = {
  id: string;
  workoutId: string;
  userId: string;
  exerciseTemplateId: string;
  exerciseTitle: string;
  exerciseIndex: number;
  setIndex: number;
  setType: string;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
  performedAt: Date;
};

export type BodyweightRow = {
  userId: string;
  date: string;
  kg: number;
  source: "hevy";
};

export function setId(workoutId: string, exerciseIndex: number, setIndex: number) {
  return `${workoutId}:${exerciseIndex}:${setIndex}`;
}

function date(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toWorkoutRow(w: HevyWorkout, userId: string): WorkoutRow {
  const startedAt = date(w.start_time);
  if (!startedAt) throw new Error(`Workout ${w.id} has an invalid start_time`);
  return {
    id: w.id,
    userId,
    startedAt,
    endedAt: date(w.end_time),
    title: w.title || null,
    routineId: w.routine_id ?? null,
    updatedAt: date(w.updated_at) ?? startedAt,
    raw: w,
  };
}

/**
 * One row per logged set, every exercise (cardio included). Classification
 * and filtering happen later in app/domain, so the raw facts stay complete.
 */
export function toSetRows(w: HevyWorkout, userId: string): SetRow[] {
  const performedAt = date(w.start_time);
  if (!performedAt) throw new Error(`Workout ${w.id} has an invalid start_time`);
  return w.exercises.flatMap((e) =>
    e.sets.map((s) => ({
      id: setId(w.id, e.index, s.index),
      workoutId: w.id,
      userId,
      exerciseTemplateId: e.exercise_template_id,
      exerciseTitle: e.title,
      exerciseIndex: e.index,
      setIndex: s.index,
      setType: s.type,
      weightKg: s.weight_kg ?? null,
      reps: s.reps ?? null,
      rpe: s.rpe ?? null,
      performedAt,
    })),
  );
}

export function toBodyweightRow(
  m: HevyBodyMeasurement,
  userId: string,
): BodyweightRow | null {
  const kg = m.weight_kg;
  if (typeof kg !== "number" || !(kg > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(m.date)) {
    return null;
  }
  return { userId, date: m.date, kg, source: "hevy" };
}

/**
 * Can workouts a full sync didn't see be deleted? Only if the run saw at least
 * as many as Hevy reports. Pages are newest-first, so a deletion in Hevy during
 * the run shifts later pages and can hide a real workout; then "unseen" would
 * include it, so we keep everything and let the next full sync catch up.
 */
export function canPruneUnseen(seen: number, hevyTotal: number): boolean {
  return seen >= hevyTotal;
}

export type SyncMode = "auto" | "full";

/**
 * Full sync (page through everything) or incremental (read /workouts/events)?
 * Incremental only once a full sync has finished and left an events cursor,
 * and never in the middle of a full sync (next_page set), which must finish.
 */
export function syncKind(
  state: { lastSyncedAt: Date | null; nextPage: number | null; eventsSince: Date | null } | null,
  mode: SyncMode,
): "full" | "incremental" {
  if (mode === "full" || !state?.lastSyncedAt || state.nextPage !== null || !state.eventsSince) return "full";
  return "incremental";
}

/** Opening the app checks Hevy for new workouts if the last sync is older than this. */
export const SYNC_ON_VISIT_AFTER_MS = 15 * 60_000;

/** Should opening a page start a quick sync? Only from a settled, finished state. */
export function isSyncDue(
  state: { status: string; lastSyncedAt: Date | null; nextPage: number | null } | null,
  now = Date.now(),
): boolean {
  return (
    state?.status === "idle" &&
    state.lastSyncedAt !== null &&
    state.nextPage === null &&
    now - state.lastSyncedAt.getTime() > SYNC_ON_VISIT_AFTER_MS
  );
}

/**
 * Reduce workout events (newest first, possibly several per workout across
 * pages) to the latest state of each workout: save it, or delete it.
 */
export function latestEvents(events: readonly HevyWorkoutEvent[]): { save: HevyWorkout[]; deleteIds: string[] } {
  const seen = new Set<string>();
  const save: HevyWorkout[] = [];
  const deleteIds: string[] = [];
  for (const e of events) {
    const id = e.type === "updated" ? e.workout.id : e.id;
    if (seen.has(id)) continue; // an older event for a workout we've already decided
    seen.add(id);
    if (e.type === "updated") save.push(e.workout);
    else deleteIds.push(id);
  }
  return { save, deleteIds };
}
