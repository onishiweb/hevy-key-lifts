import { timingSafeEqual } from "node:crypto";
import { data, Link, redirect } from "react-router";
import { eq } from "drizzle-orm";
import { db } from "~/db/client.server";
import { syncState, users } from "~/db/schema";
import { completeConnect } from "~/hevy/connect.server";
import { HevyOAuthError, resolveRedirectUri } from "~/hevy/oauth";
import { env } from "~/lib/env.server";
import { commitSession, getSession, oauthStateCookie } from "~/lib/session.server";
import { shouldSyncAfterConnect } from "~/lib/sync-after-connect";
import { enqueueInitialSync } from "~/sync/trigger.server";
import type { Route } from "./+types/auth.callback";

function sameState(a: unknown, b: string | null): boolean {
  if (typeof a !== "string" || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const stateCookie = oauthStateCookie();
  const clearState = await stateCookie.serialize("", { maxAge: 0 });
  const fail = (message: string, status = 400) =>
    data({ message }, { status, headers: { "Set-Cookie": clearState } });

  const hevyError = url.searchParams.get("error");
  if (hevyError) {
    return fail(
      hevyError === "access_denied"
        ? "You cancelled the connection in Hevy."
        : `Hevy returned an error: ${hevyError}`,
    );
  }

  const expected = await stateCookie.parse(request.headers.get("Cookie"));
  if (!sameState(expected, url.searchParams.get("state"))) {
    return fail("This sign-in link expired or was already used. Please try again.");
  }

  const code = url.searchParams.get("code");
  if (!code) return fail("Hevy didn't send an authorization code.");

  try {
    const userId = await completeConnect(
      code,
      resolveRedirectUri(request.url, env.hevyRedirectUri),
    );
    const session = await getSession(request);
    session.set("userId", userId);
    const headers = new Headers();
    headers.append("Set-Cookie", clearState);
    headers.append("Set-Cookie", await commitSession(session));
    // First connection: start the import straight away so it runs while the
    // user answers onboarding (PLAN: landing to first chart in under 30 s).
    const [[state], [user]] = await Promise.all([
      db
        .select({ status: syncState.status, lastSyncedAt: syncState.lastSyncedAt })
        .from(syncState)
        .where(eq(syncState.userId, userId)),
      db.select({ onboardedAt: users.onboardedAt }).from(users).where(eq(users.id, userId)),
    ]);
    // Also after a failed sync (e.g. the "reauth" error that sent them here), so
    // reconnecting clears it; the sync resumes where the failed run stopped.
    const sync = shouldSyncAfterConnect(state ?? null);
    if (sync) await enqueueInitialSync(userId, url.origin);
    const next = !user?.onboardedAt ? "/onboarding" : sync ? "/sync" : "/";
    return redirect(next, { headers });
  } catch (error) {
    console.error(`Hevy connect failed: ${String(error)}`);
    return fail(
      error instanceof HevyOAuthError
        ? "Hevy didn't accept the connection. Please try again."
        : "Something went wrong connecting to Hevy. Please try again.",
      502,
    );
  }
}

export default function AuthCallback({ loaderData }: Route.ComponentProps) {
  return (
    <main style={{ maxWidth: "40rem", margin: "0 auto", padding: "var(--space-8) var(--space-4)" }}>
      <h1>Couldn't connect to Hevy</h1>
      <p>{loaderData.message}</p>
      <p>
        <Link to="/">Back to Key Lifts</Link>
      </p>
    </main>
  );
}
