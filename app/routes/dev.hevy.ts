import { desc } from "drizzle-orm";
import { db } from "~/db/client.server";
import { users } from "~/db/schema";
import { hevyGet } from "~/hevy/client.server";
import { getUserId } from "~/lib/session.server";
import type { Route } from "./+types/dev.hevy";

// DEV ONLY: proxy a read-only Hevy GET for inspecting real response shapes.
//   /dev/hevy?path=/v1/workouts&page=1&pageSize=10
// Uses the session user, or the most recently created local user, so it can be
// called from scripts. 404s in production builds.
const ALLOWED = /^\/v1\/(workouts(\/count|\/events|\/[\w-]+)?|exercise_templates(\/[\w-]+)?|exercise_history\/[\w-]+|body_measurements(\/[\d-]+)?|routines(\/[\w-]+)?|routine_folders|user\/info)$/;

export async function loader({ request }: Route.LoaderArgs) {
  if (!import.meta.env.DEV) throw new Response("Not found", { status: 404 });

  const url = new URL(request.url);
  const path = url.searchParams.get("path") ?? "";
  if (!ALLOWED.test(path)) {
    return Response.json({ error: "path not allowed" }, { status: 400 });
  }
  const query = Object.fromEntries(
    [...url.searchParams].filter(([k]) => k !== "path"),
  );

  let userId = await getUserId(request);
  if (!userId) {
    const [latest] = await db
      .select({ id: users.id })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(1);
    userId = latest?.id ?? null;
  }
  if (!userId) {
    return Response.json(
      { error: "No local user. Connect Hevy at http://localhost:5173 first." },
      { status: 401 },
    );
  }

  return Response.json(await hevyGet(userId, path, query));
}
