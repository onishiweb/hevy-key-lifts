// Integration test for the refresh lease, against a real (in-process) Postgres
// with the app's migrations applied. Hevy refresh tokens are single-use, so if
// two requests ever refresh at once the second gets invalid_grant and the user
// is logged out. This test fails if the lease stops serialising refreshes.
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { NetlifyDB } from "@netlify/database-dev";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const MIGRATIONS = fileURLToPath(new URL("../../netlify/database/migrations", import.meta.url));

let pg: NetlifyDB;
let mod: typeof import("./tokens.server");
let db: typeof import("~/db/client.server").db;
let schema: typeof import("~/db/schema");
let userId: string;

beforeAll(async () => {
  pg = new NetlifyDB({ logger: () => {} });
  process.env.NETLIFY_DB_URL = await pg.start();
  process.env.NETLIFY_DB_DRIVER = "server";
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.HEVY_CLIENT_ID = "test-client";
  process.env.HEVY_CLIENT_SECRET = "test-secret";
  await pg.applyMigrations(MIGRATIONS);
  // Import after the env is set: the db client reads it at import time.
  mod = await import("./tokens.server");
  db = (await import("~/db/client.server")).db;
  schema = await import("~/db/schema");
  const [user] = await db.insert(schema.users).values({ hevyUserId: "hevy-user-1" }).returning();
  userId = user!.id;
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  // Close the app's connection pool before stopping the database.
  await (db?.$client as { end?: () => Promise<void> } | undefined)?.end?.();
  await pg?.stop();
});

beforeEach(() => vi.unstubAllGlobals());

const expired = () => new Date(Date.now() - 60_000);
const inAnHour = () => new Date(Date.now() + 3_600_000);

/** Mock Hevy's token endpoint; slow, so concurrent callers overlap. */
function mockTokenEndpoint(respond: () => { status: number; body: unknown }) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      calls.push(String((init?.body as URLSearchParams)?.get("refresh_token")));
      await new Promise((r) => setTimeout(r, 300));
      const { status, body } = respond();
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

describe("getAccessToken refresh lease", () => {
  it("returns a fresh token without calling Hevy", async () => {
    await mod.saveTokens(userId, { accessToken: "fresh", refreshToken: "r0", expiresAt: inAnHour() });
    const calls = mockTokenEndpoint(() => ({ status: 500, body: {} }));
    expect(await mod.getAccessToken(userId)).toBe("fresh");
    expect(calls).toHaveLength(0);
  });

  it("refreshes once when two requests need a new token at the same time", async () => {
    await mod.saveTokens(userId, { accessToken: "old", refreshToken: "refresh-1", expiresAt: expired() });
    const calls = mockTokenEndpoint(() => ({
      status: 200,
      body: { access_token: "new-access", refresh_token: "refresh-2", expires_in: 3600 },
    }));

    const [a, b] = await Promise.all([mod.getAccessToken(userId), mod.getAccessToken(userId)]);

    expect(calls).toEqual(["refresh-1"]); // the single-use token was spent exactly once
    expect(a).toBe("new-access");
    expect(b).toBe("new-access"); // the second caller waited for the first
    // The rotated refresh token was saved, so the next refresh works.
    const calls2 = mockTokenEndpoint(() => ({
      status: 200,
      body: { access_token: "newer", refresh_token: "refresh-3", expires_in: 3600 },
    }));
    expect(await mod.getAccessToken(userId, { forceRefresh: true })).toBe("newer");
    expect(calls2).toEqual(["refresh-2"]);
  });

  it("asks the user to reconnect, and drops the dead tokens, when Hevy says invalid_grant", async () => {
    await mod.saveTokens(userId, { accessToken: "old", refreshToken: "used", expiresAt: expired() });
    mockTokenEndpoint(() => ({ status: 400, body: { error: "invalid_grant" } }));
    await expect(mod.getAccessToken(userId)).rejects.toBeInstanceOf(mod.HevyReauthRequired);
    const { eq } = await import("drizzle-orm");
    const rows = await db.select().from(schema.oauthTokens).where(eq(schema.oauthTokens.userId, userId));
    expect(rows).toEqual([]);
  });

  it("keeps the tokens and frees the lease on a temporary Hevy error", async () => {
    await mod.saveTokens(userId, { accessToken: "old", refreshToken: "still-good", expiresAt: expired() });
    mockTokenEndpoint(() => ({ status: 503, body: { error: "temporarily_unavailable" } }));
    await expect(mod.getAccessToken(userId)).rejects.toThrow();
    // A retry can take the lease straight away and uses the same refresh token.
    const calls = mockTokenEndpoint(() => ({
      status: 200,
      body: { access_token: "recovered", refresh_token: "next", expires_in: 3600 },
    }));
    expect(await mod.getAccessToken(userId)).toBe("recovered");
    expect(calls).toEqual(["still-good"]);
  });
});
