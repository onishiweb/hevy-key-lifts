import { eq } from "drizzle-orm";
import { db } from "~/db/client.server";
import { users } from "~/db/schema";
import { parseWebhook, verifyHevySignature } from "~/hevy/webhook";
import { env } from "~/lib/env.server";
import { enqueueSync } from "~/sync/trigger.server";
import type { Route } from "./+types/webhooks.hevy";

// Hevy's app webhook: POSTed when a connected user saves a new workout. Hevy
// needs a 200 within 5 s, otherwise it retries (and after 3 failures removes
// the webhook), so this only starts the background sync and returns. Repeats
// are harmless: the sync reads the events feed, not this workout id.
export async function action({ request }: Route.ActionArgs) {
  const raw = await request.text();
  if (!verifyHevySignature(raw, request.headers.get("Hevy-Signature"), env.hevyClientSecret)) {
    console.warn("webhooks/hevy: bad or missing signature");
    return new Response("Invalid signature", { status: 401 });
  }
  const event = parseWebhook(raw);
  if (event) {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.hevyUserId, event.userId));
    if (user) await enqueueSync(user.id, new URL(request.url).origin);
    else console.warn(`webhooks/hevy: no user for Hevy id ${event.userId}`);
  }
  return new Response("ok", { status: 200 });
}
