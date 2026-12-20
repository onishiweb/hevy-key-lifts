import { getAccessToken, HevyReauthRequired } from "./tokens.server";

export const HEVY_API_URL = "https://api.hevyapp.com";

export class HevyApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly body: string,
  ) {
    super(`Hevy API ${status} for ${path}`);
    this.name = "HevyApiError";
  }
}

export type HevyUserInfo = {
  id?: string;
  username?: string;
  name?: string;
  url?: string;
  weight_unit?: "kg" | "lbs";
  distance_unit?: "kilometers" | "miles";
  is_pro?: boolean;
};

/** GET /v1/user/info with a raw access token (used during connect, before the user row exists). */
export async function fetchUserInfo(accessToken: string): Promise<HevyUserInfo> {
  const res = await fetch(new URL("/v1/user/info", HEVY_API_URL), {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  if (!res.ok) throw new HevyApiError(res.status, "/v1/user/info", await res.text());
  const body = (await res.json()) as { data?: HevyUserInfo };
  return body.data ?? {};
}

/**
 * GET a Hevy API path as this user. Refreshes the token when it's near expiry,
 * and once more on a 401 in case it was revoked or rotated early.
 */
export async function hevyGet<T>(
  userId: string,
  path: string,
  query?: Record<string, string | number>,
): Promise<T> {
  const url = new URL(path, HEVY_API_URL);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, String(v));

  const send = (token: string) =>
    fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });

  let res = await send(await getAccessToken(userId));
  if (res.status === 401) {
    res = await send(await getAccessToken(userId, { forceRefresh: true }));
    if (res.status === 401) throw new HevyReauthRequired();
  }
  if (!res.ok) throw new HevyApiError(res.status, url.pathname, await res.text());
  return (await res.json()) as T;
}
