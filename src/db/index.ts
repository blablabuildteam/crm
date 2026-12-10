import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

type DB = ReturnType<typeof drizzleNeon<typeof schema>>;
let _db: DB | null = null;

/** Neon (HTTP) in productie; lokale Postgres via `pg` als de URL naar localhost/een socket wijst. */
export function db(): DB {
  if (!_db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ontbreekt");
    const local = /@(localhost|127\.0\.0\.1)|host=\//.test(url) || process.env.DB_DRIVER === "pg";
    _db = local
      ? (drizzlePg(new Pool({ connectionString: url }), { schema }) as unknown as DB)
      : drizzleNeon(neon(url), { schema });
  }
  return _db;
}
export { schema };
