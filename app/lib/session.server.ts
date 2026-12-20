import { createCookie, createCookieSessionStorage, redirect } from "react-router";
import { env } from "./env.server";

type SessionData = { userId: string };
type SessionFlash = { notice: string };

let storage: ReturnType<
  typeof createCookieSessionStorage<SessionData, SessionFlash>
> | null = null;

function sessionStorage() {
  storage ??= createCookieSessionStorage<SessionData, SessionFlash>({
    cookie: {
      name: "__session",
      httpOnly: true,
      // Lax so the cookie survives the top-level redirect back from Hevy.
      sameSite: "lax",
      secure: env.isProduction,
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      secrets: [env.sessionSecret],
    },
  });
  return storage;
}

export function getSession(request: Request) {
  return sessionStorage().getSession(request.headers.get("Cookie"));
}

export const commitSession: ReturnType<
  typeof createCookieSessionStorage<SessionData, SessionFlash>
>["commitSession"] = (...args) => sessionStorage().commitSession(...args);

export const destroySession: ReturnType<
  typeof createCookieSessionStorage<SessionData, SessionFlash>
>["destroySession"] = (...args) => sessionStorage().destroySession(...args);

export async function getUserId(request: Request): Promise<string | null> {
  const session = await getSession(request);
  return session.get("userId") ?? null;
}

export async function requireUserId(request: Request): Promise<string> {
  const userId = await getUserId(request);
  if (!userId) throw redirect("/");
  return userId;
}

// Short-lived cookie holding the OAuth `state` between /auth/hevy and the callback.
export function oauthStateCookie() {
  return createCookie("hevy_oauth_state", {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProduction,
    path: "/auth",
    maxAge: 60 * 10,
    secrets: [env.sessionSecret],
  });
}
