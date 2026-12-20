import type { ExerciseKind } from "~/domain/types";

/** A mapping choice as a single form value: "ignore" or "<lift>:<competition|variation>". */
export type MappingChoice<L extends string> = { lift: L | null; kind: ExerciseKind };

export function encodeChoice<L extends string>(c: MappingChoice<L>): string {
  return c.lift === null || c.kind === "ignore" ? "ignore" : `${c.lift}:${c.kind}`;
}

export function decodeChoice<L extends string>(value: string, lifts: readonly L[]): MappingChoice<L> | null {
  if (value === "ignore") return { lift: null, kind: "ignore" };
  const [lift, kind] = value.split(":");
  if (!lifts.includes(lift as L)) return null;
  if (kind !== "competition" && kind !== "variation") return null;
  return { lift: lift as L, kind };
}

export function choiceOptions<L extends string>(lifts: readonly L[], label: (l: L) => string) {
  return [
    { value: "ignore", label: "Not counted" },
    ...lifts.flatMap((l) => [
      { value: `${l}:competition`, label: `${label(l)}: competition` },
      { value: `${l}:variation`, label: `${label(l)}: variation` },
    ]),
  ];
}
