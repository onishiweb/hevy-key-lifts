import { getConnectionString } from "@netlify/database";
import { neon, Pool, type NeonQueryFunction } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/netlify-db";

// Netlify sets NETLIFY_DB_URL everywhere. Locally the Vite plugin also sets
// NETLIFY_DB_DRIVER=server (plain Postgres via `pg`), which drizzle() handles
// on its own.
//
// In production it uses Neon's serverless HTTP driver, and drizzle-orm
// 1.0.0-rc.6 has a bug there: netlify-db/session.js calls
// `httpClient(sql, params)`, which @neondatabase/serverless 1.x rejects
// ("can only be called as a tagged-template function"). We pass our own client
// whose call goes through `.query()`. Remove this once Drizzle fixes it.
function createDb() {
  if (process.env.NETLIFY_DB_DRIVER === "server") return drizzle();

  const connectionString = getConnectionString();
  const sql = neon(connectionString);
  const httpClient = Object.assign(
    (query: string, params?: unknown[], opts?: object) =>
      sql.query(query, params, opts),
    sql,
  ) as unknown as NeonQueryFunction<false, false>;

  return drizzle({
    client: {
      driver: "serverless",
      httpClient,
      pool: new Pool({ connectionString }),
      connectionString,
    },
  });
}

export const db = createDb();
