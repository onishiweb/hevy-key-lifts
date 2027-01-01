import { createHmac, timingSafeEqual } from "node:crypto";
import type { HevyWebhookPayload } from "./types";

/**
 * Check Hevy's `Hevy-Signature: sha256=<hex>` header: an HMAC-SHA256 of the
 * raw request body, keyed with the app's client secret.
 */
export function verifyHevySignature(rawBody: string, header: string | null, secret: string): boolean {
  const match = header?.trim().match(/^sha256=([0-9a-f]{64})$/i);
  if (!match) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(match[1]!, "hex"));
}

/** The webhook body, or null if it isn't a workout.created event we can use. */
export function parseWebhook(rawBody: string): HevyWebhookPayload | null {
  try {
    const body = JSON.parse(rawBody) as Partial<HevyWebhookPayload>;
    if (body.type !== "workout.created" || typeof body.userId !== "string" || !body.userId) return null;
    return body as HevyWebhookPayload;
  } catch {
    return null;
  }
}
