import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "~/lib/env.server";

export const SYNC_FUNCTION_PATH = "/.netlify/functions/sync-initial-background";
const TOKEN_TTL_MS = 5 * 60_000;

// Signed request body so only our own server can start a sync for a user.
function sign(payload: string) {
  return createHmac("sha256", env.sessionSecret).update(`sync:${payload}`).digest("base64url");
}

export function createSyncToken(userId: string, now = Date.now()) {
  const payload = `${userId}.${now + TOKEN_TTL_MS}`;
  return { userId, expires: now + TOKEN_TTL_MS, sig: sign(payload) };
}

export function verifySyncToken(body: unknown, now = Date.now()): string | null {
  if (!body || typeof body !== "object") return null;
  const { userId, expires, sig } = body as Record<string, unknown>;
  if (typeof userId !== "string" || typeof expires !== "number" || typeof sig !== "string") {
    return null;
  }
  if (expires < now) return null;
  const expected = Buffer.from(sign(`${userId}.${expires}`));
  const received = Buffer.from(sig);
  return expected.length === received.length && timingSafeEqual(expected, received)
    ? userId
    : null;
}
