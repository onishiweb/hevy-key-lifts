// Pure mapping from Hevy responses to DB rows. All weights stay in kg.
import type { HevyBodyMeasurement, HevyWorkout } from "~/hevy/types";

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
