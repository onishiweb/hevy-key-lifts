import { kgToLb } from "~/domain/units";

export type Unit = "kg" | "lb";

/** Display precision: kg to the nearest 0.5, lb to the nearest 1. */
export function toUnit(kg: number, unit: Unit): number {
  return unit === "lb" ? Math.round(kgToLb(kg)) : Math.round(kg * 2) / 2;
}

/** "120.5 kg" / "266 lb". */
export function formatWeight(kg: number, unit: Unit, { suffix = true } = {}): string {
  const v = toUnit(kg, unit);
  const text = Number.isInteger(v) ? v.toLocaleString("en-GB") : v.toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return suffix ? `${text} ${unit}` : text;
}

/** Signed difference, e.g. "+2.5 kg", "−1 lb", or "±0 kg". */
export function formatDelta(kg: number, unit: Unit): string {
  const v = toUnit(Math.abs(kg), unit);
  if (v === 0) return `±0 ${unit}`;
  return `${kg > 0 ? "+" : "−"}${formatWeight(Math.abs(kg), unit)}`;
}

/** GL points to 2 dp (score sheets use 3; 2 is plenty on a dashboard). */
export function formatPoints(points: number): string {
  return points.toFixed(2);
}

const DATE_FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const SHORT_DATE_FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "18 Dec 2026"; same year as `now` → "18 Dec". */
export function formatDate(isoDate: string, now = new Date()): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return d.getUTCFullYear() === now.getUTCFullYear() ? SHORT_DATE_FMT.format(d) : DATE_FMT.format(d);
}

export function formatSet(set: { weightKg: number; reps: number; rpe: number | null }, unit: Unit): string {
  return `${formatWeight(set.weightKg, unit, { suffix: false })} × ${set.reps}${set.rpe !== null ? ` @ RPE ${set.rpe}` : ""}`;
}
