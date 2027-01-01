// Discipline-agnostic domain types. Lift-specific knowledge lives in
// app/disciplines/*, never here.

export type ExerciseKind = "competition" | "variation" | "ignore";

export type LiftClassification<L extends string = string> = {
  /** Null means the exercise doesn't count towards any lift. */
  lift: L | null;
  kind: ExerciseKind;
  /** Why: a user override, the curated stock table, the custom-name rules, or nothing matched. */
  source: "user" | "stock" | "name" | "none";
};

export type StockTemplateRule<L extends string> = {
  lift: L | null;
  kind: ExerciseKind;
  /** Hevy's title, for readability and Settings. */
  title: string;
};

export interface Discipline<L extends string = string> {
  id: string;
  lifts: readonly L[];
  /** Curated Hevy stock templates by id. Stock ids not listed are ignored. */
  stockTemplates: Readonly<Record<string, StockTemplateRule<L>>>;
  /** Classify a custom exercise by its name, or null if it isn't one of this discipline's lifts. */
  classifyCustomName(title: string): { lift: L; kind: Exclude<ExerciseKind, "ignore"> } | null;
}

export type E1rmMethod = "rpe" | "epley" | "actual";

/** One logged set, as stored in `sets`. Weights are kg. */
export type LoggedSet = {
  performedAt: Date;
  /** Calendar day of the session in the user's time zone ("YYYY-MM-DD"). Falls back to the UTC day. */
  day?: string;
  exerciseTemplateId: string;
  exerciseTitle: string;
  setType: string;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
};
