import { defineConfig } from "drizzle-kit";

// Netlify applies everything in netlify/database/migrations automatically on
// deploy (production and each deploy preview's own branch). Locally, run
// `npx netlify db migrations apply`.
export default defineConfig({
  dialect: "postgresql",
  schema: "./app/db/schema.ts",
  out: "netlify/database/migrations",
});
