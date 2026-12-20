import { count } from "drizzle-orm";
import { db } from "~/db/client.server";
import { users } from "~/db/schema";

// Liveness + DB check. Returns no user data, only whether the query worked.
export async function loader() {
  try {
    await db.select({ n: count() }).from(users);
    return Response.json({ ok: true, db: "ok" });
  } catch (error) {
    console.error("healthz db check failed", error);
    return Response.json({ ok: false, db: "error" }, { status: 503 });
  }
}
