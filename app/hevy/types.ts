// Hevy API types for the read endpoints Key Lifts uses.
//
// The OpenAPI spec (app/hevy/openapi.d.ts, generated) marks every field
// optional and misses a few fields. These types reflect what real responses
// contain (598 workouts / 12,817 sets checked on 2026-12-20, see
// docs/hevy-api.md). Fields that were always present are required here.
// Anything the spec documents but we haven't seen stays optional or nullable.
//
// The compile-time checks at the bottom keep these in step with the
// generated spec types: if Hevy changes a field's type, `npm run hevy:types`
// followed by `npm run typecheck` will fail.

import type { components } from "./openapi";

type Schemas = components["schemas"];

/** ISO 8601 timestamp string. Hevy mixes "+00:00" and "Z" forms; always parse with Date. */
export type IsoDateTime = string;
/** "YYYY-MM-DD" */
export type IsoDate = string;

/**
 * Stock template ids are 8 uppercase hex chars ("D04AC939"); custom exercises
 * use lowercase UUIDs.
 */
export type ExerciseTemplateId = string;

export type SetType = "normal" | "warmup" | "dropset" | "failure";

export type HevySet = {
  /** 0-based order within the exercise. */
  index: number;
  type: SetType;
  /** Always kg, even for lb users (so expect values like 31.75). Null for bodyweight/cardio. */
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  /** 6–10 in 0.5 steps when logged; null when not. */
  rpe: number | null;
  custom_metric: number | null;
};

export type HevyExerciseNote = {
  id: string;
  content: string;
  created_at: IsoDateTime;
};

export type HevyWorkoutExercise = {
  /** 0-based order within the workout. */
  index: number;
  title: string;
  /** Null when empty (the spec says string). */
  notes: string | null;
  pinned_notes: HevyExerciseNote[];
  exercise_template_id: ExerciseTemplateId;
  superset_id: number | null;
  sets: HevySet[];
};

export type HevyWorkoutMedia = {
  type: "image" | "video";
  url: string;
  thumbnail_url?: string;
};

export type HevyWorkout = {
  id: string;
  title: string;
  routine_id: string | null;
  /** Empty string when unset. */
  description: string | null;
  start_time: IsoDateTime;
  end_time: IsoDateTime;
  updated_at: IsoDateTime;
  created_at: IsoDateTime;
  media: HevyWorkoutMedia[];
  exercises: HevyWorkoutExercise[];
};

export type HevyPage = { page: number; page_count: number };

/** GET /v1/workouts. Newest first by start_time, pageSize ≤ 10. */
export type HevyWorkoutsPage = HevyPage & { workouts: HevyWorkout[] };

export type HevyWorkoutUpdatedEvent = { type: "updated"; workout: HevyWorkout };
export type HevyWorkoutDeletedEvent = {
  type: "deleted";
  id: string;
  deleted_at?: IsoDateTime;
};
export type HevyWorkoutEvent = HevyWorkoutUpdatedEvent | HevyWorkoutDeletedEvent;

/**
 * GET /v1/workouts/events. Newest first, pageSize ≤ 10. Creations arrive as
 * "updated". ALWAYS pass `since`: without it the endpoint returns no events,
 * despite the documented 1970 default.
 */
export type HevyWorkoutEventsPage = HevyPage & { events: HevyWorkoutEvent[] };

export type HevyExerciseType =
  | "weight_reps"
  | "reps_only"
  | "bodyweight_reps"
  | "bodyweight_weighted"
  | "bodyweight_assisted"
  | "bodyweight_assisted_reps"
  | "duration"
  | "weight_duration"
  | "distance_duration"
  | "short_distance_weight"
  | "floors_duration"
  | "steps_duration"
  // Hevy adds types over time; don't break on new ones.
  | (string & {});

export type HevyEquipment = NonNullable<Schemas["ExerciseTemplate"]["equipment"]>;

export type HevyExerciseTemplate = {
  id: ExerciseTemplateId;
  title: string;
  type: HevyExerciseType;
  primary_muscle_group: string;
  secondary_muscle_groups: string[];
  equipment: HevyEquipment;
  is_custom: boolean;
  thumbnail_url: string | null;
};

/** GET /v1/exercise_templates. pageSize ≤ 100; includes the account's custom exercises. */
export type HevyExerciseTemplatesPage = HevyPage & {
  exercise_templates: HevyExerciseTemplate[];
};

export type HevyExerciseHistoryEntry = {
  workout_id: string;
  workout_title: string;
  workout_start_time: IsoDateTime;
  workout_end_time: IsoDateTime;
  exercise_template_id: ExerciseTemplateId;
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  rpe: number | null;
  custom_metric: number | null;
  set_type: SetType;
};

/** GET /v1/exercise_history/{templateId} (optional start_date / end_date). */
export type HevyExerciseHistory = { exercise_history: HevyExerciseHistoryEntry[] };

/**
 * Body measurement. Fields with no value are OMITTED, not null. `id` and
 * `created_at` are returned but not in the spec.
 */
export type HevyBodyMeasurement = {
  id?: number;
  date: IsoDate;
  created_at?: IsoDateTime;
  weight_kg?: number | null;
  lean_mass_kg?: number | null;
  fat_percent?: number | null;
} & Partial<Record<string, number | string | null>>;

/** GET /v1/body_measurements. Newest date first, pageSize ≤ 10. */
export type HevyBodyMeasurementsPage = HevyPage & {
  body_measurements: HevyBodyMeasurement[];
};

export type HevyUserInfo = {
  id: string;
  username: string;
  name: string;
  url: string;
  /** Note "lbs", not "lb". */
  weight_unit: "kg" | "lbs";
  distance_unit: "kilometers" | "miles";
  is_pro: boolean;
};

/** GET /v1/user/info */
export type HevyUserInfoResponse = { data: HevyUserInfo };

/** App webhook body (POST to our URL), signed with Hevy-Signature. */
export type HevyWebhookPayload = {
  type: "workout.created";
  workoutId: string;
  userId: string;
};

// ── Compile-time drift checks against the generated spec types ──────────────
// Each observed type must stay assignable to the spec's (all-optional) shape,
// ignoring fields the spec gets wrong (`notes`, `description`) and our stricter
// literal unions.
type Assert<T extends true> = T;
type AssignableTo<A, B> = [A] extends [B] ? true : false;
type Loose<T> = { [K in keyof T]?: unknown };

export type _DriftChecks = [
  Assert<AssignableTo<HevySet, Loose<Schemas["Set"]> & Omit<Schemas["Set"], "type">>>,
  Assert<AssignableTo<HevyExerciseTemplate, Omit<Schemas["ExerciseTemplate"], "type">>>,
  Assert<AssignableTo<Omit<HevyWorkout, "exercises" | "description">, Omit<Schemas["Workout"], "exercises" | "description">>>,
  Assert<AssignableTo<HevyExerciseHistoryEntry, Omit<Schemas["ExerciseHistoryEntry"], "set_type">>>,
  Assert<AssignableTo<HevyUserInfo, Schemas["UserInfo"]>>,
];
