import { eq } from "drizzle-orm";
import { db } from "~/db/client.server";
import { syncState, users } from "~/db/schema";
import { env } from "~/lib/env.server";
import { fetchUserInfo, type HevyUserInfo } from "./client.server";
import { exchangeCode, HevyOAuthError } from "./oauth";
import { saveTokens } from "./tokens.server";

/**
 * Finish the OAuth callback: swap the code for tokens, create or update the
 * user, store encrypted tokens. Returns our internal user id.
 */
export async function completeConnect(code: string, redirectUri: string): Promise<string> {
  const grant = await exchangeCode({
    code,
    clientId: env.hevyClientId,
    clientSecret: env.hevyClientSecret,
    redirectUri,
  });
  if (!grant.refreshToken) {
    throw new HevyOAuthError("invalid_response", 502, "Token response had no refresh_token");
  }

  // Profile gives us the display name and unit preference. If it fails
  // (e.g. read-profile scope missing), fall back to what the token response had.
  let info: HevyUserInfo = {};
  try {
    info = await fetchUserInfo(grant.accessToken);
  } catch (error) {
    console.warn(`Hevy user info failed during connect: ${String(error)}`);
  }

  const hevyUserId = info.id ?? grant.hevyUserId;
  if (!hevyUserId) {
    throw new HevyOAuthError("invalid_response", 502, "Could not determine the Hevy user id");
  }

  const profile = {
    displayName: info.name || info.username || grant.username,
    ...(info.weight_unit && { unitPref: info.weight_unit === "lbs" ? ("lb" as const) : ("kg" as const) }),
  };

  const [user] = await db
    .insert(users)
    .values({ hevyUserId, ...profile })
    .onConflictDoUpdate({ target: users.hevyUserId, set: profile })
    .returning({ id: users.id });
  if (!user) throw new Error("User upsert returned no row");

  await saveTokens(user.id, { ...grant, refreshToken: grant.refreshToken });
  await db.insert(syncState).values({ userId: user.id }).onConflictDoNothing();
  return user.id;
}

/** Delete the user and everything we stored for them (FKs cascade). */
export async function deleteUserData(userId: string) {
  await db.delete(users).where(eq(users.id, userId));
}
