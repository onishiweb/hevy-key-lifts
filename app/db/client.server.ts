import { neon } from "@netlify/neon";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

// neon() reads NETLIFY_DATABASE_URL, which Netlify DB sets automatically.
export const db = drizzle({ client: neon(), schema, casing: "snake_case" });
