// Draait de Drizzle-migraties uit ./drizzle tegen DATABASE_URL. Wordt aangeroepen in de Vercel-build.
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { migrate } from "drizzle-orm/neon-http/migrator";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.log("[migrate] geen DATABASE_URL, migraties overgeslagen");
  process.exit(0);
}
await migrate(drizzle(neon(url)), { migrationsFolder: "./drizzle" });
console.log("[migrate] database is up-to-date");
