# Hevy API notes

Verified 2026-12-20 against the published spec and the developer portal. Real responses came from one account: 598 workouts (Nov 2022 to Dec 2026), 12,817 sets and 492 exercise templates. Only field shapes and stock template ids are recorded here, never personal data.

- Spec: `docs/hevy-openapi.json`, a copy of https://developers.hevy.com/openapi.json (v0.0.1).
- Types: `app/hevy/types.ts` holds the aliases to use. They're tightened to match observed responses and checked against the generated `app/hevy/openapi.d.ts` at compile time.
- Regenerate types with `npm run hevy:types` (add `-- --fetch` to pull the latest spec first), then run `npm run typecheck`.
- Dev-only inspection: with `npm run dev` running and Hevy connected locally, `GET /dev/hevy?path=/v1/...` proxies read-only calls. It returns 404 in production builds.

Base URL: `https://api.hevyapp.com`. OAuth requests send `Authorization: Bearer <token>`. A personal API key uses the `api-key` header instead (Hevy Pro only, not used by this app).

---

## OAuth

| | |
|---|---|
| Authorize | `https://hevy.com/oauth/authorize?client_id=…&redirect_uri=…&state=…` (no `scope` param; scopes are fixed on the app) |
| Token | `POST https://hevy.com/api/token` (form-encoded) |
| Code | Single use, expires after 10 min. A declined consent returns `?error=access_denied`. |
| Access token | 1 hour (`expires_in: 3600`) |
| Refresh | `grant_type=refresh_token`. **Single-use refresh tokens**: each refresh returns a new one and invalidates the old. Never refresh concurrently. |
| PKCE | Not supported or documented. The confidential client uses `client_secret`. |
| Revocation | No endpoint. Users remove the app in Hevy. |

Token response:
```json
{ "access_token": "…", "token_type": "Bearer", "expires_in": 3600, "refresh_token": "…",
  "user_id": "uuid", "username": "jane_lifts", "profile_pic": "https://…" }
```
Store `user_id`: app webhooks identify the user by it. Every app also gets the username and profile picture, whatever its scopes.

Errors use the standard OAuth shape `{"error","error_description"}`:
- `401 invalid_client`: bad credentials.
- `invalid_grant`: bad or used code, or a dead refresh token. On refresh, this means the user must reconnect.

The exchange also sends `redirect_uri`, and Hevy accepts it.

### App registration
- Up to 5 redirect URIs, exact match. They must be `https://`; `http://localhost` is allowed for development.
- One optional webhook URL (see below). Up to 10 apps per account.
- Apps start in development and need "Apply for review" before other users can connect. **Do this well before the beta in week 3.**
- The app may use "Hevy" in its name but must not claim sponsorship, endorsement or partnership.

### Scopes
Each `modify-*` scope includes its `read-*` counterpart. Key Lifts only reads.

| Scope | Endpoints | Needed |
|---|---|---|
| `read-workout` | `/v1/workouts`, `/count`, `/events`, `/{id}`, `/v1/exercise_history/{templateId}` | Yes |
| `read-exercise` | `/v1/exercise_templates`, `/{id}`, `/v1/pinned_notes` | Yes |
| `read-body-measurement` | `/v1/body_measurements`, `/{date}` | Yes (bodyweight) |
| `read-profile` | `/v1/user/info` | Yes (units) |
| `read-routine` | `/v1/routines`, `/v1/routine_folders` | Optional |

---

## Endpoints (read)

All list endpoints return `{ page, page_count, <items>: [] }`. A page past `page_count` returns 200 with an empty list. A `pageSize` above the max returns **400**.

| Endpoint | Max pageSize | Order | Notes |
|---|---|---|---|
| `GET /v1/workouts` | **10** | newest `start_time` first | No `since` filter. A full sync costs 1 request per 10 workouts. |
| `GET /v1/workouts/count` | – | – | `{ workout_count }`. Use it for the sync progress bar. |
| `GET /v1/workouts/{id}` | – | – | 404 if missing or deleted |
| `GET /v1/workouts/events?since=` | 10 | newest `updated_at` first | See below |
| `GET /v1/exercise_templates` | 100 | – | Stock and the account's custom templates (492 on the test account, 5 pages) |
| `GET /v1/exercise_templates/{id}` | – | – | |
| `GET /v1/exercise_history/{templateId}` | – | – | Flat per-set rows. Optional `start_date`/`end_date` (ISO). Unpaginated. |
| `GET /v1/body_measurements` | 10 | newest `date` first | |
| `GET /v1/user/info` | – | – | `{ data: { id, username, name, url, weight_unit, distance_unit, is_pro } }` |

### Workout (observed)
```
id, title, routine_id (null on 59% of workouts), description ("" when unset),
start_time, end_time, created_at, updated_at, media[], exercises[]
exercise: index (0-based), title, notes (null when empty; spec says string),
          pinned_notes[], exercise_template_id, superset_id (number|null), sets[]
set:      index (0-based), type, weight_kg, reps, distance_meters,
          duration_seconds, rpe, custom_metric (all nullable)
```
- `type` values seen: `normal` 88%, `warmup` 11%, `dropset` 1%. `failure` is documented but wasn't seen.
- `weight_kg` is always kg, with float values like 31.75 coming from lb entry. It's null for bodyweight and cardio sets, and sometimes 0.
- `reps` is null on duration and distance sets.
- **`rpe` was null on all 12,817 sets** on the test account. Treat RPE as rare (see the flags below).
- Timestamps: `start_time`/`end_time` look like `2026-12-18T07:40:54+00:00`, while `updated_at`/`created_at` look like `…T08:36:19.240Z`. Always parse with `Date`.
- Template ids: stock templates use 8 uppercase hex characters (`D04AC939`). Custom templates use lowercase UUIDs.

### Workout events (incremental sync)
- Shape: `{ type: "updated", workout: Workout }` or `{ type: "deleted", id, deleted_at }`. **New workouts arrive as `updated`.** Every workout created since the probe date was present.
- **Always pass `since`.** Omitting it returns `page_count: 1, events: []`, even though the spec says it defaults to 1970. With an explicit `since=1970-01-01T00:00:00Z`, it returns the full history.
- Accepts `2026-11-20T00:00:00Z` or `2026-11-20`.
- No deletes occurred during testing, so the `deleted` shape is still from the spec only.

### Exercise templates
`{ id, title, type, primary_muscle_group, secondary_muscle_groups[], equipment, is_custom, thumbnail_url }`

`type` values seen: `weight_reps`, `reps_only`, `duration`, `bodyweight_weighted`, `distance_duration`, `bodyweight_assisted`, `short_distance_weight`, `floors_duration` and `steps_duration`. That's more than the spec's `CustomExerciseType` enum lists.

### Body measurements
`{ id, date, created_at, weight_kg, fat_percent, … }`. **Fields without a value are omitted**, not null. `id` and `created_at` are missing from the spec. Bodyweight for GL comes from `weight_kg`.

### Units
`/v1/user/info` → `weight_unit: "kg" | "lbs"`. Map `"lbs"` to our `"lb"`. The default is kg if unset.

---

## Webhooks (app webhook)

Configured on the OAuth app. Hevy POSTs **only when a connected user saves a new workout**:
```
POST <webhook url>
Content-Type: application/json
Hevy-Signature: sha256=<hex HMAC-SHA256 of the raw body, keyed with the client secret>

{ "type": "workout.created", "workoutId": "…", "userId": "<user_id from the token response>" }
```
- Verify the signature over the **raw body** with a timing-safe compare. After a secret rotation, requests are signed with the new secret.
- Respond **200 within 5 s**. Any other response, including other 2xx codes, is retried 3 times (after 1, 5 and 15 min), so the same workoutId can arrive more than once and handling must be idempotent. After the last failure Hevy **removes the webhook URL** and emails the owner. Redirects aren't followed.
- The URL must be public (no localhost or private IPs).
- App webhooks don't need Hevy Pro. They fire for users who granted a workout scope.
- Then fetch `GET /v1/workouts/{workoutId}` with that user's token.

## Rate limits

| Method | Path | Limit | Per |
|---|---|---|---|
| ALL | every request | **1,000 / 5 min** | IP address |
| POST | /v1/workouts | 1,000 / 24 h | account |
| POST | /v1/routines | 40 / 5 min | account |
| PUT | /v1/routines/{id} | 20 / 5 min | account |

There are other write limits, irrelevant to us. On a limit, wait for the window to pass before retrying.

---

## Stock exercise templates for powerlifting

These are ids from the stock catalogue. They're assumed to be global across accounts: same ids, with thumbnails from a shared CDN. **This is unconfirmed until a second (beta) account is checked.**

**Competition lifts**

| Lift | Id | Title |
|---|---|---|
| Squat | `D04AC939` | Squat (Barbell) |
| Bench | `79D0BB3A` | Bench Press (Barbell) |
| Deadlift | `C6272009` | Deadlift (Barbell) |
| Deadlift | `D20D7BBE` | Sumo Deadlift (counts as competition, per PLAN) |

**Barbell variations** (count towards the lift's variation layer, never the competition PR)

| Lift | Id | Title |
|---|---|---|
| Squat | `CE1054CE` | Pause Squat (Barbell) |
| Squat | `38FC1AB9` | Box Squat (Barbell) |
| Squat | `5046D0A9` | Front Squat |
| Squat | `1283BBA6` | Full Squat: the same movement as Squat (Barbell). **Decided:** it defaults to a variation, and the user can map it to competition in Settings. |
| Squat | `40C6A9FC` | Zercher Squat |
| Squat | `6622E5A0` | Sumo Squat (Barbell) |
| Bench | `35B51B87` | Bench Press - Close Grip (Barbell) |
| Bench | `E644F828` | Bench Press - Wide Grip (Barbell) |
| Bench | `867AC3B6` | Feet Up Bench Press (Barbell) |
| Bench | `50DFDFAB` | Incline Bench Press (Barbell) |
| Bench | `DA0F0470` | Decline Bench Press (Barbell) |
| Deadlift | `2B4B7310` | Romanian Deadlift (Barbell) |
| Deadlift | `2A48E443` | Straight Leg Deadlift |
| Deadlift | `B923B230` | Deadlift (Trap bar). Equipment is `barbell`, but it's a variation. |

**Not variations, despite the name.** These should be ignored by default: Good Morning (Barbell) `4180C405` (**decided:** not a deadlift variation), Goblet Squat, Bulgarian Split Squat, Split Squat, Hack Squat (both), Pendulum Squat, Belt Squat, Pistol and Assisted Pistol Squat, Jump Squat, Sissy Squat, Overhead Squat, Squat Row, Landmine Squat and Press, Lateral Squat, all Squat/Bench/Deadlift variants on dumbbell, machine, Smith machine, cable, band or suspension, Deadlift High Pull, and single-leg RDLs.

No stock template exists for pause bench, pause deadlift, Spoto, pin or Larsen presses, deficit or block pulls, or SSB squats. **Those come in as custom exercises**, so the name fallback in the classifier is essential.

---

## ⚠️ Where this contradicts or refines PLAN.md

1. **Incremental sync needs both the webhook and polling.** PLAN says "webhook if available → otherwise scheduled". The webhook exists but only covers `workout.created`. Edits and deletes only show up in `/v1/workouts/events`. Plan: webhook for fast new-workout pickup, plus events polling (scheduled function and sync-on-visit) for edits and deletes.
2. **`/workouts/events` needs an explicit `since`.** Store the last successful events-sync timestamp in `sync_state` (the role PLAN gives `last_workout_cursor`). Overlap by a few minutes and upsert idempotently.
3. **The schema should gain `workouts.updated_at` and `workouts.routine_id`.** `updated_at` lets us skip unchanged workouts when syncing. `routine_id` is set on 41% of workouts, which is enough to help suggest block boundaries, but the 7-day gap rule still has to carry most of the load.
4. **RPE is likely rare in practice.** The test account has zero RPE across four years. Epley will be the default path. The RPE chart needs fixture-based tests, and the UI shouldn't assume RPE exists (no "add RPE" nagging, and "hard sets" must work from the reps-from-max rule alone).
5. **The classifier name fallback needs exclusions.** "squat"/"deadlift" keywords alone produce false positives. Real examples include custom isometric holds and unstable-surface squats, plus the stock goblet, split and hack squats. Use explicit ids for stock templates. For custom templates, require the base lift name plus a barbell context or known modifier, with a deny-list (hold, goblet, split, hack, pistol, jump, bosu, sissy, belt, machine, smith, dumbbell, kettlebell, band, cable).
6. **The units value is `"lbs"`, not `"lb"`.** Map it at the edge. Hevy's unit setting *is* exposed, so PLAN's priority (1) works.
7. **Dropsets** (1% of sets). PLAN only excludes warmups from e1RM. Dropsets rarely set a max, but should be excluded from "top set" and hard-set counts to be safe.
8. **Sync cost.** With 10 workouts per request, the test account's 598 workouts took 60 requests (~31 s paced). The 1,000/5 min limit is **per IP and shared across all users** on Netlify's egress, so the initial sync must be throttled and resumable (cursor = page) to cope with several beta users syncing at once.
9. **Two "barbell squat" stock templates.** `Squat (Barbell)` and `Full Squat` are the same movement. **Decided:** Full Squat defaults to a variation, and a Settings mapping can promote it to competition.
10. **App review.** Other users can't connect until Hevy approves the app. Submit the review early in week 2 so the week 3 beta isn't blocked.
11. **Stack (already handled).** The project uses Netlify Database (`@netlify/database`) instead of the legacy Neon extension, React Router v8 and Drizzle 1.0 RC.
