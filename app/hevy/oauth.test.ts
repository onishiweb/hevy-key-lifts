import { describe, expect, it, vi } from "vitest";
import {
  buildAuthorizeUrl,
  exchangeCode,
  HevyOAuthError,
  needsRefresh,
  parseTokenResponse,
  refreshGrant,
  REFRESH_MARGIN_MS,
  resolveRedirectUri,
} from "./oauth";

const PROD = "https://key-lifts.netlify.app/auth/callback";

describe("buildAuthorizeUrl", () => {
  it("includes client_id, redirect_uri and state", () => {
    const url = new URL(
      buildAuthorizeUrl({ clientId: "cid", redirectUri: PROD, state: "s t" }),
    );
    expect(url.origin + url.pathname).toBe("https://hevy.com/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("cid");
    expect(url.searchParams.get("redirect_uri")).toBe(PROD);
    expect(url.searchParams.get("state")).toBe("s t");
  });
});

describe("resolveRedirectUri", () => {
  it("uses localhost origin in local dev", () => {
    expect(resolveRedirectUri("http://localhost:5173/auth/hevy", PROD)).toBe(
      "http://localhost:5173/auth/callback",
    );
  });
  it("uses the configured URI everywhere else", () => {
    expect(resolveRedirectUri("https://key-lifts.netlify.app/auth/hevy", PROD)).toBe(PROD);
    expect(resolveRedirectUri("https://evil.example/auth/hevy", PROD)).toBe(PROD);
    expect(resolveRedirectUri("https://localhost/auth/hevy", PROD)).toBe(PROD);
  });
});

describe("parseTokenResponse", () => {
  it("parses the documented shape", () => {
    const grant = parseTokenResponse(
      {
        access_token: "a",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "r",
        user_id: "u1",
        username: "jane",
      },
      1_000,
    );
    expect(grant).toEqual({
      accessToken: "a",
      refreshToken: "r",
      expiresAt: new Date(1_000 + 3_600_000),
      hevyUserId: "u1",
      username: "jane",
    });
  });

  it("tolerates missing optional fields", () => {
    const grant = parseTokenResponse({ access_token: "a" }, 0);
    expect(grant.refreshToken).toBeNull();
    expect(grant.hevyUserId).toBeNull();
    expect(grant.expiresAt).toEqual(new Date(3_600_000));
  });

  it("rejects responses without an access token", () => {
    expect(() => parseTokenResponse(null)).toThrow(HevyOAuthError);
    expect(() => parseTokenResponse({ refresh_token: "r" })).toThrow(/access_token/);
  });
});

describe("needsRefresh", () => {
  it("refreshes inside the margin", () => {
    const now = 10_000_000;
    expect(needsRefresh(new Date(now + REFRESH_MARGIN_MS + 1), now)).toBe(false);
    expect(needsRefresh(new Date(now + REFRESH_MARGIN_MS), now)).toBe(true);
    expect(needsRefresh(new Date(now - 1), now)).toBe(true);
  });
});

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("token requests", () => {
  it("posts a form-encoded authorization_code grant", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, { access_token: "a", refresh_token: "r", expires_in: 60 }),
    );
    const grant = await exchangeCode(
      { code: "c", clientId: "id", clientSecret: "sec", redirectUri: PROD },
      fetchImpl as unknown as typeof fetch,
    );
    expect(grant.accessToken).toBe("a");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://hevy.com/api/token");
    const body = init.body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({
      grant_type: "authorization_code",
      code: "c",
      client_id: "id",
      client_secret: "sec",
      redirect_uri: PROD,
    });
  });

  it("maps OAuth errors and flags invalid_grant as needing reauth", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(400, { error: "invalid_grant", error_description: "used" }),
    );
    const err = await refreshGrant(
      { refreshToken: "r", clientId: "id", clientSecret: "sec" },
      fetchImpl as unknown as typeof fetch,
    ).catch((e) => e);
    expect(err).toBeInstanceOf(HevyOAuthError);
    expect(err.code).toBe("invalid_grant");
    expect(err.status).toBe(400);
    expect(err.requiresReauth).toBe(true);
  });

  it("handles non-JSON error bodies", async () => {
    const fetchImpl = vi.fn(async () => new Response("Bad Gateway", { status: 502 }));
    const err = await refreshGrant(
      { refreshToken: "r", clientId: "id", clientSecret: "sec" },
      fetchImpl as unknown as typeof fetch,
    ).catch((e) => e);
    expect(err.code).toBe("token_request_failed");
    expect(err.requiresReauth).toBe(false);
  });
});
