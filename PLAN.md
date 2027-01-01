# Key Lifts (working title) — Build Plan

Entry for the Hevy API developer competition. **Deadline: 16 Jan 2027. Feature freeze: 14 Jan.**

A powerlifting-specific companion to Hevy: tracks squat, bench and deadlift (and their variations) as estimated 1RMs, totals and IPF GL points over time, compares training blocks, projects meet attempts, and generates shareable cards.

Target categories: Niche solution (primary), Data visualization, Insight. Also in the running for Community Choice (most connected users) and Staff Favorite (craft, finished enough for daily use).

---

## Principles (agents: read these first)

1. **Correct numbers before pretty charts.** Every metric must trace back to logged sets. Never invent data.
2. **Be honest about estimates.** Every e1RM point carries the method used (`rpe` | `epley` | `actual`). The UI distinguishes estimated values from actual singles.
3. **Discipline-pluggable, powerlifting-only.** All lift-specific knowledge lives in `app/disciplines/powerlifting.ts`. No hard-coded "squat" logic elsewhere. Do not build other disciplines.
4. **Fast setup.** Getting from landing page to first chart should take under 30 seconds, plus however long sync takes.
5. **Metric (kg) internally.** Hevy stores kg. Convert only at display time.
6. **Raw/classic is the default.** Equipped is a setting, not an onboarding question.

### Units
- Unit preference priority: (1) Hevy's own unit setting, if the API exposes it; (2) default to **kg** (competition unit everywhere), not a locale guess; (3) user override in Settings.
- Rounding: meet attempts always round to 2.5 kg. Training suggestions in lb round to 5 lb.
- If the display unit is lb, also show the kg value next to meet attempts, because lifters submit attempts in kg.
- Bodyweight follows the user's unit. No stone support.

### Scores
- IPF GL (classic, 3-lift) is the default; DOTS is a toggle in Settings.
- If bodyweight is missing, hide the score and prompt for one. Never show a misleading score.

---

## Stack

| Concern | Choice |
|---|---|
| Framework | React Router v7, framework mode, TypeScript strict |
| Hosting | Netlify (`@netlify/vite-plugin-react-router`) |
| DB | Netlify DB (Neon Postgres) + Drizzle ORM |
| Initial sync | Netlify Background Function (15 min limit) |
| Incremental sync | `/v1/workouts/events` since a cursor, started by the Hevy webhook (`/webhooks/hevy`), on visit (>15 min since last sync) and by a 6-hourly Scheduled Function |
| Charts | visx |
| Share images | Satori + `@resvg/resvg-wasm` in a Netlify Function; cache PNGs in Netlify Blobs |
| Styling | CSS Modules or vanilla-extract, with design tokens defined up front |
| Tests | Vitest for domain logic (e1RM, classifier, blocks, meet projection) |

**Satori constraints:** flexbox only, no grid. Fonts must be loaded as ArrayBuffers. Design the cards within these limits from the start.

---

## Hevy API — verify first

Before writing sync code, read the current Hevy API docs and record the findings in `docs/hevy-api.md`:

- OAuth endpoints, scopes, token lifetime, refresh flow
- Workouts endpoint: pagination shape, page size limit, the shape of an exercise and a set (weight_kg, reps, rpe, set type such as warmup/normal/failure/dropset)
- Exercise templates: IDs for the stock squat, bench and deadlift and their variations
- Whether bodyweight/body measurements are exposed
- Whether the user's unit preference (kg/lb) is exposed
- Whether webhooks or a "workouts since" / events endpoint exist
- Rate limits

**Do not guess field names.** Generate TypeScript types from the docs or from real responses.

---

## Data model (Drizzle)

```
users            id, hevy_user_id, display_name, unit_pref ('kg'|'lb'),
                 sex ('m'|'f'|null), equipment ('raw'|'equipped'), created_at
oauth_tokens     user_id, access_token (encrypted), refresh_token (encrypted), expires_at
sync_state       user_id, status ('idle'|'running'|'error'), last_synced_at,
                 last_workout_cursor, error
workouts         id (hevy id), user_id, started_at, ended_at, title, raw jsonb
sets             id, workout_id, user_id, exercise_template_id, exercise_title,
                 set_index, set_type, weight_kg, reps, rpe, performed_at
exercise_mapping user_id, exercise_template_id, lift ('squat'|'bench'|'deadlift'|null),
                 kind ('competition'|'variation'|'ignore'), source ('auto'|'user')
bodyweights      user_id, date, kg, source ('hevy'|'manual')
blocks           id, user_id, name, start_date, end_date, source ('auto'|'user')
meets            id, user_id, name, date, federation
```

Keep `raw` jsonb on workouts so the data can be reprocessed without a resync. Index `sets(user_id, exercise_template_id, performed_at)`.

---

## Domain logic (`app/domain/`, pure functions, fully tested)

### e1RM
- Ignore warmup sets. Ignore sets with reps > 10, where estimates become unreliable.
- reps == 1 and no RPE → `actual`.
- RPE present → use an RPE chart (Tuchscherer-style % table, RPE 6–10 at 0.5 steps, 1–10 reps) → `rpe`.
- Otherwise Epley: `w * (1 + reps/30)` → `epley`.
- The per-day lift value is the max e1RM across competition-movement sets that day. Variations are stored separately and never set the competition PR.

### Classifier
- Map Hevy template IDs to lift and kind through a curated table in `disciplines/powerlifting.ts`.
- Fallback for custom exercises: normalised name matching ("paused", "pause", "spoto", "pin", "tempo", "ssb", "safety bar", "deficit", "block", "sumo", "conventional", "close grip", "larsen", "box").
- Sumo and conventional deadlift both count as competition deadlift.
- Anything unmatched → `null` (ignored), surfaced in Settings for the user to map.
- User overrides always win.

### Totals and scores
- Total = best recent e1RM per lift. Default rolling window: 8 weeks. Also show "best actual total" when all three lifts have logged singles.
  - *Decided 2026-12-20:* a competition single ≥ 90% of the max going into its day **overrides older estimates** (the window restarts at that day; same-day and later sets still count). A real heavy lift beats an old high-rep Epley estimate; light technique singles don't reset anything. Applies to current max, totals, chart lines and blocks. Chart lines end at each lift's last session.
  - *Estimated / Actual switch:* one choice (cookie, per device) for the dashboard and lift pages. Actual makes the best-singles total the headline and draws each lift's heaviest single to date, all time (no 8-week window). Variation charts always use estimates.
- IPF GL with the official coefficients for sex × equipment × event (classic/equipped 3-lift). Use the bodyweight nearest the date. No bodyweight → hide GL and prompt the user for one.

### Blocks
- Auto-suggest a boundary at a gap of ≥ 7 days or a change in routine ID set.
  - *Implemented as (2026-12-20, tuned on real data):* 7+ rest days (8+ days between sessions); program switch = a routine unseen in the previous 21 days where ≤ 20% of the next 21 days' workouts still use earlier routines (strays don't split); no routine split within 14 days of a block start; blocks with < 4 sessions merge into the next (comeback fragments). Re-suggesting only replaces untouched blocks after the last edited one.
- Users can create, rename, merge and split blocks. The stored user blocks are the source of truth.
- Per-block stats for each lift: top e1RM, average intensity (% of block-start e1RM), hard sets (RPE ≥ 7 or within ~4 reps of the estimated max), tonnage.
  - *Decided 2026-12-20:* the block's "change" is best e1RM **within the block** minus the max going in, not the max at the block's end (blocks often end with a deload).

### Meet projection
- Inputs: meet date and current e1RM trend (linear fit over the last 6–8 weeks, capped at +2.5%/month).
- Opener ≈ 90–92% of projected, second ≈ 95–97%, third ≈ 100–102%, all rounded to 2.5 kg.
- Show the assumptions plainly. Provide conservative and aggressive variants.

### Plateau (stretch)
- e1RM slope ≈ 0 for ≥ 4 weeks while hard sets are flat or rising → flag with a plain-language explanation.

---

## Routes

```
/                 landing + Connect Hevy
/auth/callback    OAuth
/onboarding       sex, bodyweight (units from Hevy if available; equipment defaults to raw)
/sync             progress (polls sync_state)
/dashboard        S/B/D e1RM chart, total + GL, recent PRs
/lift/:lift       single-lift deep dive, competition vs variations layer
/blocks           block list + side-by-side comparison
/meet             meet mode
/share            card picker + preview + download/share
/settings         exercise mapping, blocks, units, disconnect + delete data
```

Netlify functions: `sync-background` (incremental or full sync for one user), `sync-scheduled` (every 6 h), `card` (PNG generation).

---

## Share cards (1080×1920 story, 1080×1080 square)

1. **Current status**: S/B/D e1RM, total, GL, three sparklines.
2. **Block recap**: block name, start → end delta per lift, hard sets.
3. **Meet plan**: openers, seconds and thirds.
4. **(stretch) Year with the Big 3**: a humorous recap ("long-term relationship: bench", "ghosted: front squat since March").

Every card carries the app name and URL, since cards are the main distribution channel. Use the Web Share API on mobile with download as the fallback.

---

## Schedule and acceptance criteria

### Week 1 — 20–27 Dec: Foundation
- [x] Scaffold RR7 + Netlify + Drizzle + Vitest; deploy an empty app.
- [x] `docs/hevy-api.md` complete; types generated.
- [x] OAuth connect/refresh/disconnect working against my account.
- [x] Background initial sync + sync progress page.
- [x] Classifier + e1RM + tests (≥ 90% coverage on `domain/`).
- **Done when:** my own e1RM history for S/B/D prints as a table that matches what I believe my numbers are.

### Week 2 — 28 Dec–3 Jan: Dashboard (minimum viable entry)
- [x] Onboarding (sex, equipment, units, bodyweight).
- [x] Dashboard: e1RM chart (estimated vs actual marked), total, GL.
- [x] Lift deep-dive with variations layer.
- [x] Blocks: auto-suggest + edit + comparison view.
- [x] Settings: exercise mapping overrides.
- **Done when:** submittable as-is.

### Week 3 — 4–10 Jan: Share + Meet
- [ ] Card function, the three core cards, Blobs caching.
- [ ] Meet mode.
- [x] Incremental sync.
- [ ] Onboard 5–10 beta lifters; collect feedback.

### Week 4 — 11–16 Jan: Polish + submit
- [ ] Empty states (new users, no RPE, no bodyweight, no deadlifts…).
- [ ] Error/token-expiry handling; resync button.
- [ ] Mobile pass, accessibility pass (chart colour contrast, keyboard access).
- [ ] Data deletion on disconnect.
- [ ] Stretch: plateau flag, Year-with-the-Big-3 card.
- [ ] **14 Jan freeze.** Write the submission, record a demo video, take screenshots.

**Cut order if late:** Year card → plateau → square card variants → block auto-suggest (manual blocks only) → meet aggressive/conservative variants.

---

## Agent task prompts (run in order, one per session)

1. "Read PLAN.md. Scaffold the project per the Stack section, deploy to Netlify, set up Drizzle with the Data model schema and Vitest. No features yet."
2. "Read the Hevy API docs and write `docs/hevy-api.md` plus TypeScript types, per the 'Hevy API — verify first' section. Flag anything that contradicts PLAN.md."
3. "Implement OAuth (connect, callback, refresh, disconnect) with encrypted token storage."
4. "Implement the initial sync as a Netlify Background Function writing workouts and sets, plus the /sync progress page."
5. "Implement `app/domain/` e1RM, classifier and `disciplines/powerlifting.ts` with tests, per Domain logic. Add a dev-only route that dumps my S/B/D e1RM history as a table."
6. Onwards: one task per checklist item, always referencing PLAN.md and its acceptance criteria.

## Open decisions
- [x] App name: **Key Lifts** (working title). It's deliberately discipline-neutral; the powerlifting specificity lives in the product. Check domain and App Store availability before final.
- [x] Units: Hevy setting → kg fallback → override (see Units)
- [x] Scores: GL default, DOTS toggle; raw default
- [x] Show **best single** (heaviest competition 1-rep set actually lifted, any RPE) next to **best e1RM** everywhere a lift's best appears. Estimates are labelled as estimates. `app/domain/history.ts` → `bestSingles()`.
