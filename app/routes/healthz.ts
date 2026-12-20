import { count } from "drizzle-orm";
import { db } from "~/db/client.server";
import { users } from "~/db/schema";

// Liveness + DB check. Returns no user data, only whether the query worked.
export async function loader() {
  try {
    await db.select({ n: count() }).from(users);
    return Response.json({ ok: true, db: "ok" });
  } catch (error) {
    // Log as a string: Netlify's log viewer drops non-string console args.
    const e = error as Error & { cause?: unknown };
    console.error(
      `healthz db check failed: ${e?.name}: ${e?.message} | cause: ${String(e?.cause)}`,
    );
    return Response.json({ ok: false, db: "error" }, { status: 503 });
  }
}
