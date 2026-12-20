import { defineConfig } from "drizzle-kit";

// `generate` works offline. `migrate`/`studio` need the DB URL, so run them via
// `netlify dev:exec`, which injects NETLIFY_DATABASE_URL from the linked site.
export default defineConfig({
  dialect: "postgresql",
  schema: "./app/db/schema.ts",
  out: "./drizzle",
  casing: "snake_case",
  dbCredentials: { url: process.env.NETLIFY_DATABASE_URL ?? "" },
});
