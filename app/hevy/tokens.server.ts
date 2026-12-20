import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "~/db/client.server";
import { oauthTokens } from "~/db/schema";
import { decrypt, encrypt, parseKey } from "~/lib/crypto.server";
import { env } from "~/lib/env.server";
import { HevyOAuthError, needsRefresh, refreshGrant, type TokenSet } from "./oauth";

/** Thrown when the user has to go through Connect again. */
export class HevyReauthRequired extends Error {
  constructor(message = "Hevy connection expired. Please reconnect.") {
    super(message);
    this.name = "HevyReauthRequired";
  }
}

const LEASE_SECONDS = 30;
const WAIT_TIMEOUT_MS = 15_000;
const WAIT_INTERVAL_MS = 400;

const key = () => parseKey(env.tokenEncryptionKey);

/** Insert or replace a user's tokens (encrypted) and clear any refresh lease. */
export async function saveTokens(
  userId: string,
  tokens: TokenSet & { refreshToken: string },
) {
  const k = key();
  const values = {
    accessToken: encrypt(tokens.accessToken, k),
    refreshToken: encrypt(tokens.refreshToken, k),
    expiresAt: tokens.expiresAt,
    refreshLockUntil: null,
    updatedAt: new Date(),
  };
  await db
    .insert(oauthTokens)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: oauthTokens.userId, set: values });
}

async function readRow(userId: string) {
  const [row] = await db
    .select()
    .from(oauthTokens)
    .where(eq(oauthTokens.userId, userId));
  return row ?? null;
}

/**
 * A valid access token for this user, refreshing it if needed.
 *
 * Hevy refresh tokens are single-use, so concurrent refreshes would log the
 * user out. A row-level lease (`refresh_lock_until`) makes sure only one
 * request refreshes. Others wait for the new token to land.
 */
export async function getAccessToken(
  userId: string,
  opts: { forceRefresh?: boolean } = {},
): Promise<string> {
  const row = await readRow(userId);
  if (!row) throw new HevyReauthRequired();
  if (!opts.forceRefresh && !needsRefresh(row.expiresAt)) {
    return decrypt(row.accessToken, key());
  }

  const [leased] = await db
    .update(oauthTokens)
    .set({ refreshLockUntil: sql`now() + make_interval(secs => ${LEASE_SECONDS})` })
    .where(
      and(
        eq(oauthTokens.userId, userId),
        // Only if nobody refreshed since we read it…
        eq(oauthTokens.updatedAt, row.updatedAt),
        // …and nobody else holds a live lease.
        or(isNull(oauthTokens.refreshLockUntil), lt(oauthTokens.refreshLockUntil, sql`now()`)),
      ),
    )
    .returning();

  if (!leased) return waitForRefresh(userId, row.updatedAt);

  const k = key();
  try {
    const grant = await refreshGrant({
      refreshToken: decrypt(leased.refreshToken, k),
      clientId: env.hevyClientId,
      clientSecret: env.hevyClientSecret,
    });
    await saveTokens(userId, {
      ...grant,
      refreshToken: grant.refreshToken ?? decrypt(leased.refreshToken, k),
    });
    return grant.accessToken;
  } catch (error) {
    if (error instanceof HevyOAuthError && error.requiresReauth) {
      await db.delete(oauthTokens).where(eq(oauthTokens.userId, userId));
      throw new HevyReauthRequired();
    }
    await db
      .update(oauthTokens)
      .set({ refreshLockUntil: null })
      .where(eq(oauthTokens.userId, userId));
    throw error;
  }
}

async function waitForRefresh(userId: string, staleUpdatedAt: Date): Promise<string> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, WAIT_INTERVAL_MS));
    const row = await readRow(userId);
    if (!row) throw new HevyReauthRequired();
    if (row.updatedAt.getTime() !== staleUpdatedAt.getTime()) {
      return decrypt(row.accessToken, key());
    }
  }
  throw new Error("Timed out waiting for another request to refresh the Hevy token");
}
