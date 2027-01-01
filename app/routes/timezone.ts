import { and, eq, isNull } from "drizzle-orm";
import { data, redirect } from "react-router";
import { db } from "~/db/client.server";
import { users } from "~/db/schema";
import { requireUserId } from "~/lib/session.server";
import { isValidTimeZone } from "~/lib/time-zone";
import type { Route } from "./+types/timezone";

// Stores the browser's time zone the first time a signed-in page loads, so
// sessions are dated on the user's own calendar. Only fills an empty value:
// travelling never silently moves old sessions to other days. Settings changes
// it on purpose.
export async function action({ request }: Route.ActionArgs) {
  const userId = await requireUserId(request);
  const timeZone = (await request.formData()).get("timeZone");
  if (!isValidTimeZone(timeZone)) return data({ ok: false }, { status: 400 });
  await db
    .update(users)
    .set({ timeZone })
    .where(and(eq(users.id, userId), isNull(users.timeZone)));
  return { ok: true };
}

export const loader = () => redirect("/");
