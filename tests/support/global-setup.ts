import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { testDatabaseUrl, adminDatabaseUrl, TEST_DB } from "./env";

/** Maakt één keer per run een schone testdatabase aan en draait alle migraties erop (zoals de Vercel-build). */
export default async function setup() {
  const admin = new Pool({ connectionString: adminDatabaseUrl() });
  try {
    await admin.query(`drop database if exists ${TEST_DB} with (force)`);
    await admin.query(`create database ${TEST_DB}`);
  } catch (e) {
    throw new Error(`Geen testdatabase: start Postgres (zie docs/ontwikkelen.md) of zet TEST_DATABASE_URL. ${e instanceof Error ? e.message : e}`);
  } finally {
    await admin.end();
  }
  const pool = new Pool({ connectionString: testDatabaseUrl() });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
}
