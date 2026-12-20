import { lbToKg } from "~/domain/units";

export type Unit = "kg" | "lb";
export type Sex = "m" | "f";

export type OnboardingValues = {
  unit: Unit;
  /** null = prefer not to say (scores stay hidden). */
  sex: Sex | null;
  /** null = no bodyweight given (scores stay hidden until one is added). */
  bodyweightKg: number | null;
  /** True when the user kept the value prefilled from Hevy unchanged. */
  bodyweightFromHevy: boolean;
};

export type OnboardingErrors = Partial<Record<"unit" | "sex" | "bodyweight", string>>;

/** Plausible adult bodyweight range, in kg. Rejects unit mix-ups and typos. */
export const BODYWEIGHT_MIN_KG = 30;
export const BODYWEIGHT_MAX_KG = 250;

/**
 * Parse a bodyweight input in the given unit. Empty → { kg: null }.
 * Accepts a decimal comma; rejects implausible values with a unit hint.
 */
export function parseBodyweight(
  raw: FormDataEntryValue | null,
  unit: Unit,
): { kg: number | null } | { error: string } {
  const text = String(raw ?? "").trim().replace(",", ".");
  if (text === "") return { kg: null };
  const n = Number(text);
  if (!Number.isFinite(n) || n <= 0) return { error: "Enter a number, e.g. 82.5." };
  const kg = unit === "lb" ? lbToKg(n) : n;
  if (kg < BODYWEIGHT_MIN_KG || kg > BODYWEIGHT_MAX_KG) {
    return { error: `That doesn't look right. Enter your bodyweight in ${unit}.` };
  }
  return { kg: Math.round(kg * 100) / 100 };
}

export function parseOnboardingForm(
  form: FormData,
): { ok: true; values: OnboardingValues } | { ok: false; errors: OnboardingErrors } {
  const errors: OnboardingErrors = {};

  const unit = form.get("unit");
  if (unit !== "kg" && unit !== "lb") errors.unit = "Choose kg or lb.";

  const sexRaw = form.get("sex");
  let sex: Sex | null = null;
  if (sexRaw === "m" || sexRaw === "f") sex = sexRaw;
  else if (sexRaw !== "unspecified") errors.sex = "Choose an option.";

  let bodyweightKg: number | null = null;
  const bw = parseBodyweight(form.get("bodyweight"), unit === "lb" ? "lb" : "kg");
  if ("error" in bw) errors.bodyweight = bw.error;
  else bodyweightKg = bw.kg;

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  // The prefill is sent as kg; "unchanged" means the same to within display rounding.
  const prefillKg = Number(form.get("prefillKg"));
  const bodyweightFromHevy =
    bodyweightKg !== null &&
    Number.isFinite(prefillKg) &&
    prefillKg > 0 &&
    Math.abs(prefillKg - bodyweightKg) < (unit === "lb" ? 0.05 : 0.01) + 1e-9;

  return { ok: true, values: { unit: unit as Unit, sex, bodyweightKg, bodyweightFromHevy } };
}
