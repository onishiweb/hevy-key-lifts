import { randomBytes } from "node:crypto";
import { redirect } from "react-router";
import { buildAuthorizeUrl, resolveRedirectUri } from "~/hevy/oauth";
import { env } from "~/lib/env.server";
import { oauthStateCookie } from "~/lib/session.server";
import type { Route } from "./+types/auth.hevy";

// Start the Hevy OAuth flow. POST from the Connect button; GET works too so a
// plain link can be used.
async function start(request: Request) {
  const state = randomBytes(24).toString("base64url");
  const url = buildAuthorizeUrl({
    clientId: env.hevyClientId,
    redirectUri: resolveRedirectUri(request.url, env.hevyRedirectUri),
    state,
  });
  return redirect(url, {
    headers: { "Set-Cookie": await oauthStateCookie().serialize(state) },
  });
}

export const loader = ({ request }: Route.LoaderArgs) => start(request);
export const action = ({ request }: Route.ActionArgs) => start(request);
