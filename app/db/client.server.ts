import { drizzle } from "drizzle-orm/netlify-db";

// Reads NETLIFY_DB_URL, which Netlify Database sets in builds, functions and
// local dev (via @netlify/vite-plugin or `netlify dev`).
export const db = drizzle();
