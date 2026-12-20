# Hevy API notes

Status: **partial.** The OAuth section was verified on 2026-12-20, and the flow was tested against the live token endpoint. The rest of the checklist in PLAN.md ("Hevy API — verify first") belongs to agent task 2.

Sources:
- OpenAPI spec: https://developers.hevy.com/openapi.json (version 0.0.1, server `https://api.hevyapp.com`)
- Developer portal: https://developers.hevy.com. It's a JS app, so these notes came from its bundle: the Authentication, OAuth apps and Rate limits pages.

## OAuth

| | |
|---|---|
| Authorize URL | `https://hevy.com/oauth/authorize` |
| Token URL | `https://hevy.com/api/token` |
| Auth on API calls | `Authorization: Bearer <access_token>` (the personal API key uses the `api-key` header instead) |
| Access token lifetime | 1 hour (`expires_in: 3600`) |
| Refresh | `grant_type=refresh_token`. **Refresh tokens are single-use**: each refresh returns a new one and the old one stops working. Save it before using the new access token, and never refresh the same token concurrently (needs a per-user lock). |
| PKCE | Not mentioned in the docs. Flow uses `client_secret` server-side. |
| `state` | Required in practice. Generate a random value and verify it on callback. |

Authorize request:
```
https://hevy.com/oauth/authorize?client_id=…&redirect_uri=…&state=…
```
The examples don't pass a `scope` parameter. Scopes appear to be fixed on the app registration.

Callback: `<redirect_uri>?code=AUTH_CODE&state=…`

Token exchange: form-encoded POST with `grant_type=authorization_code`, `code`, `client_id`, `client_secret`. Response:
```json
{
  "access_token": "…",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "…",
  "user_id": "5c3a9b8e-…",
  "username": "jane_lifts",
  "profile_pic": "https://…"
}
```
The response includes `user_id`, so it can go straight into `users.hevy_user_id`.

### Observed behaviour (tested 2026-12-20)
- Token errors use the standard OAuth JSON shape `{"error": "...", "error_description": "..."}`:
  - Bad client credentials: `401 invalid_client`.
  - Bad or used authorization code: `invalid_grant: Invalid authorization code`.
  - Bad refresh token: `invalid_grant`. We treat `invalid_grant` on refresh as "reconnect required" and delete the stored tokens.
- The token exchange also sends `redirect_uri` (standard OAuth). Hevy accepts it.
- No token revocation endpoint is documented. Disconnect deletes our data only, and users can remove the app in Hevy.

### Implementation
- `app/hevy/oauth.ts`: pure helpers (unit tested).
- `app/hevy/tokens.server.ts`: encrypted storage plus refresh with a row lease (`oauth_tokens.refresh_lock_until`) so single-use refresh tokens are never spent twice.
- `app/hevy/client.server.ts`: `hevyGet()`. Refreshes near expiry, and on a 401 retries once with a forced refresh.

### App registration rules
- Up to 5 redirect URIs per app, exact match. They must be `https://`, with no `#fragment` and no credentials. `http://localhost` is allowed for development.
- An optional webhook URL per app, which must be public http/https. Webhook payloads still need documenting (task 2).
- Up to 10 apps per account. Apps start in development and must go through "Apply for review" before other users can connect.
- The app name may include "Hevy", but the app must not claim to be sponsored by, endorsed by or a partner of Hevy.

### Scopes
Each `modify-*` scope includes its `read-*` counterpart.

| Scope | Endpoints | Key Lifts needs it? |
|---|---|---|
| `read-workout` | GET /v1/workouts, /count, /events, /{id}, /v1/exercise_history/{templateId} | **Yes**: sync, incremental sync via `/events` |
| `read-exercise` | GET /v1/exercise_templates, /{id}, /v1/pinned_notes | **Yes**: classifier (template titles for custom exercises) |
| `read-body-measurement` | GET /v1/body_measurements, /{date} | **Yes**: bodyweight for GL |
| `read-profile` | GET /v1/user/info (includes `weight_unit`: `kg`\|`lbs`) | **Yes**: unit preference |
| `read-routine` | GET /v1/routines, /v1/routine_folders | Optional: block suggestions from routine changes |
| `modify-*` | writes | No. Key Lifts is read-only. |

## Answered by the spec (details still to come in task 2)
- Unit preference: **exposed** via `GET /v1/user/info` → `weight_unit` (`"kg"` | `"lbs"`, default kg). Note the spelling is `lbs`, not `lb`.
- Bodyweight: **exposed** via `/v1/body_measurements`.
- Incremental sync: `GET /v1/workouts/events` (updates and deletes since a date). Webhooks are also available per OAuth app.
- Set types: `warmup` | `normal` | `failure` | `dropset`.

## Rate limits
| Method | Path | Limit | Per |
|---|---|---|---|
| ALL | every request | 1,000 / 5 min | IP address |
| POST | /v1/workouts | 1,000 / 24 h | account |

The IP-wide limit is shared across all users syncing from Netlify's egress IPs. Throttle initial syncs accordingly.
