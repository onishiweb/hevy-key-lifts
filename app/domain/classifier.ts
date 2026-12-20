import type { Discipline, ExerciseKind, LiftClassification } from "./types";

/** Hevy stock template ids are 8 uppercase hex chars; custom ones are UUIDs. */
export function isStockTemplateId(id: string): boolean {
  return /^[0-9A-F]{8}$/.test(id);
}

export type MappingOverride<L extends string> = { lift: L | null; kind: ExerciseKind };

/**
 * Decide what an exercise counts as. Precedence:
 *   1. the user's override (always wins)
 *   2. the discipline's curated stock table (unlisted stock templates are ignored)
 *   3. name rules, for custom exercises only
 *   4. otherwise ignored, and surfaced in Settings for the user to map
 */
export function classifyExercise<L extends string>(
  exercise: { templateId: string; title: string },
  discipline: Discipline<L>,
  overrides: ReadonlyMap<string, MappingOverride<L>> = new Map(),
): LiftClassification<L> {
  const override = overrides.get(exercise.templateId);
  if (override) {
    return {
      lift: override.kind === "ignore" ? null : override.lift,
      kind: override.lift === null ? "ignore" : override.kind,
      source: "user",
    };
  }

  const stock = discipline.stockTemplates[exercise.templateId];
  if (stock) return { lift: stock.lift, kind: stock.kind, source: "stock" };

  if (!isStockTemplateId(exercise.templateId)) {
    const byName = discipline.classifyCustomName(exercise.title);
    if (byName) return { ...byName, source: "name" };
  }

  return { lift: null, kind: "ignore", source: "none" };
}
