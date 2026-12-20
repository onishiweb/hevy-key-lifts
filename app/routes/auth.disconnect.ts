import { redirect } from "react-router";
import { deleteUserData } from "~/hevy/connect.server";
import { destroySession, getSession } from "~/lib/session.server";
import type { Route } from "./+types/auth.disconnect";

// Disconnect = delete everything we hold for this user, then sign out.
// Hevy documents no token-revocation endpoint; users can also remove the app
// from their Hevy account settings.
export async function action({ request }: Route.ActionArgs) {
  const session = await getSession(request);
  const userId = session.get("userId");
  if (userId) await deleteUserData(userId);
  return redirect("/", {
    headers: { "Set-Cookie": await destroySession(session) },
  });
}

export const loader = () => redirect("/");
