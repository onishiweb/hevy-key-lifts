export const KG_PER_LB = 0.45359237;

export function kgToLb(kg: number): number {
  return kg / KG_PER_LB;
}

export function lbToKg(lb: number): number {
  return lb * KG_PER_LB;
}

/** Round to the nearest multiple of `step` (e.g. 2.5 kg for meet attempts). */
export function roundTo(value: number, step: number): number {
  if (step <= 0) throw new RangeError("step must be positive");
  return Math.round(value / step) * step;
}
