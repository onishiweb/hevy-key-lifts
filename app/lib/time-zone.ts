/** Is this an IANA time zone the runtime knows (e.g. "Europe/London")? */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The zone a user's days are counted in; UTC until one is stored. */
export function userTimeZone(user: { timeZone: string | null }): string {
  return user.timeZone && isValidTimeZone(user.timeZone) ? user.timeZone : "UTC";
}
