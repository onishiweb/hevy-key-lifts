# Key Lifts

Powerlifting companion for Hevy. See [PLAN.md](PLAN.md) for the build plan and [docs/hevy-api.md](docs/hevy-api.md) for Hevy API notes.

## Stack
React Router (framework mode, SSR) on Netlify Functions · Netlify Database (`@netlify/database`) + Drizzle 1.0 RC (`drizzle-orm/netlify-db`) · Vitest.

## Local development
```sh
npm install
cp .env.example .env      # fill in Hevy client id/secret etc.
npm run dev               # http://localhost:5173 (Netlify features emulated by @netlify/vite-plugin)
```

| Script | |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build (also emits `.netlify/v1/functions`) |
| `npm run typecheck` | Route typegen + `tsc` |
| `npm test` / `npm run coverage` | Vitest (coverage gate 90% on `app/domain`, `app/disciplines`) |
| `npm run db:generate -- --name <slug>` | Generate a migration from `app/db/schema.ts` into `netlify/database/migrations/` |
| `npx netlify db migrations apply` | Apply pending migrations to the **local** database |
| `npx netlify db status` | Show local DB + applied/pending migrations |

## Deploying
Pushing to `main` deploys to https://key-lifts.netlify.app. Netlify provisions the database on the first deploy (because `@netlify/database` is installed) and applies any pending migrations in `netlify/database/migrations` before publishing. A failed migration blocks the publish. Each deploy preview gets its own database branch.

Check the deployed DB with `curl https://key-lifts.netlify.app/healthz`.

Env vars (Netlify → Project configuration → Environment variables): see `.env.example`. `NETLIFY_DB_URL` is set by Netlify; don't set it by hand.

### Migration rules
- Never edit a migration after it's been deployed. Change the schema and generate a new one.
- Prefer backwards-compatible changes (expand, then contract) because previews and production share migration history.

## Notes
- TypeScript is pinned to 5.9: TS 7 breaks `@netlify/vite-plugin-react-router`'s dependency tree at build time.
- Uses Netlify Database (`@netlify/database`), not the legacy `@netlify/neon` extension that PLAN.md's stack table implies.
- React Router is v8 (current release). PLAN.md says v7, and the framework-mode APIs are the same.
