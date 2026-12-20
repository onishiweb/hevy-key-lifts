# Key Lifts

Powerlifting companion for Hevy. See [PLAN.md](PLAN.md) for the build plan and [docs/hevy-api.md](docs/hevy-api.md) for Hevy API notes.

## Stack
React Router (framework mode, SSR) on Netlify Functions · Netlify DB (Neon Postgres) + Drizzle · Vitest.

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
| `npm run db:generate` | Generate SQL migrations from `app/db/schema.ts` |
| `netlify dev:exec npm run db:migrate` | Apply migrations (needs `NETLIFY_DATABASE_URL`) |

## Deploying
1. Push this repo to GitHub, then **Netlify → Add new project → Import from Git**. `netlify.toml` already sets the build command and publish dir.
2. Add a database: `npx netlify db init` (or Extensions → Neon in the UI). This sets `NETLIFY_DATABASE_URL`.
3. Set the env vars from `.env.example` under Site configuration → Environment variables.
4. Run migrations: `npx netlify link`, then `npm run db:generate && netlify dev:exec npm run db:migrate`.

## Notes
- TypeScript is pinned to 5.9: TS 7 breaks `@netlify/vite-plugin-react-router`'s dependency tree at build time.
- React Router is v8 (current release). PLAN.md says v7, and the framework-mode APIs are the same.
