/** What the headline numbers and chart lines report: estimated maxes, or singles actually lifted. */
export const BASES = ["estimated", "actual"] as const;
export type Basis = (typeof BASES)[number];

const ONE_YEAR = 60 * 60 * 24 * 365;

export function isBasis(v: unknown): v is Basis {
  return typeof v === "string" && (BASES as readonly string[]).includes(v);
}

/** Read the choice from a Cookie header. Unknown or missing → "estimated". */
export function basisFromCookie(header: string | null): Basis {
  const value = header?.match(/(?:^|;\s*)basis=([^;]+)/)?.[1];
  return isBasis(value) ? value : "estimated";
}

export function basisCookie(basis: Basis): string {
  return `basis=${basis}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
}
