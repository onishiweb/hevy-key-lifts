// Pure helpers for Hevy's OAuth flow. See docs/hevy-api.md.

export const HEVY_AUTHORIZE_URL = "https://hevy.com/oauth/authorize";
export const HEVY_TOKEN_URL = "https://hevy.com/api/token";

/** Refresh this long before the access token actually expires. */
export const REFRESH_MARGIN_MS = 2 * 60 * 1000;

export type TokenSet = {
  accessToken: string;
  /** Null when a refresh response omits it: keep the existing one. */
  refreshToken: string | null;
  expiresAt: Date;
};

export type TokenGrant = TokenSet & {
  hevyUserId: string | null;
  username: string | null;
};

export class HevyOAuthError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    description?: string,
  ) {
    super(description ? `${code}: ${description}` : code);
    this.name = "HevyOAuthError";
  }

  /** The grant is dead (revoked, expired or already used): the user must reconnect. */
  get requiresReauth() {
    return this.code === "invalid_grant";
  }
}

export function buildAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(HEVY_AUTHORIZE_URL);
  url.searchParams.set("client_id", opts.clientId);
  url.searchParams.set("redirect_uri", opts.redirectUri);
  url.searchParams.set("state", opts.state);
  return url.toString();
}

/**
 * Pick the redirect URI for this request. Local dev uses its own localhost
 * origin; everything else uses the configured (registered) production URI.
 * Never derive it from an arbitrary Host header.
 */
export function resolveRedirectUri(
  requestUrl: string,
  configured: string,
): string {
  const { protocol, hostname, origin } = new URL(requestUrl);
  if (protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1")) {
    return `${origin}/auth/callback`;
  }
  return configured;
}

export function parseTokenResponse(body: unknown, now = Date.now()): TokenGrant {
  if (!body || typeof body !== "object") {
    throw new HevyOAuthError("invalid_response", 502, "Token response was not an object");
  }
  const b = body as Record<string, unknown>;
  if (typeof b.access_token !== "string" || !b.access_token) {
    throw new HevyOAuthError("invalid_response", 502, "Token response had no access_token");
  }
  const expiresIn = typeof b.expires_in === "number" ? b.expires_in : 3600;
  return {
    accessToken: b.access_token,
    refreshToken: typeof b.refresh_token === "string" ? b.refresh_token : null,
    expiresAt: new Date(now + expiresIn * 1000),
    hevyUserId: typeof b.user_id === "string" ? b.user_id : null,
    username: typeof b.username === "string" ? b.username : null,
  };
}

export function needsRefresh(expiresAt: Date, now = Date.now()): boolean {
  return expiresAt.getTime() - REFRESH_MARGIN_MS <= now;
}

async function postToken(
  params: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<TokenGrant> {
  const res = await fetchImpl(HEVY_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams(params),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body ?? {}) as { error?: unknown; error_description?: unknown };
    throw new HevyOAuthError(
      typeof err.error === "string" ? err.error : "token_request_failed",
      res.status,
      typeof err.error_description === "string" ? err.error_description : undefined,
    );
  }
  return parseTokenResponse(body);
}

export function exchangeCode(
  opts: { code: string; clientId: string; clientSecret: string; redirectUri: string },
  fetchImpl: typeof fetch = fetch,
) {
  return postToken(
    {
      grant_type: "authorization_code",
      code: opts.code,
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      redirect_uri: opts.redirectUri,
    },
    fetchImpl,
  );
}

export function refreshGrant(
  opts: { refreshToken: string; clientId: string; clientSecret: string },
  fetchImpl: typeof fetch = fetch,
) {
  return postToken(
    {
      grant_type: "refresh_token",
      refresh_token: opts.refreshToken,
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
    },
    fetchImpl,
  );
}
