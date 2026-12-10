// Draait de Drizzle-migraties uit ./drizzle tegen DATABASE_URL. Wordt aangeroepen in de Vercel-build.
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.log("[migrate] geen DATABASE_URL, migraties overgeslagen");
  process.exit(0);
}
const local = /@(localhost|127\.0\.0\.1)|host=\//.test(url) || process.env.DB_DRIVER === "pg";
if (local) {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({ connectionString: url });
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  await pool.end();
} else {
  const { neon } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-http");
  const { migrate } = await import("drizzle-orm/neon-http/migrator");
  // Neon schaalt naar nul: na een rustige periode kan het endpoint even nodig hebben om te starten.
  for (let attempt = 1; ; attempt++) {
    try {
      await migrate(drizzle(neon(url)), { migrationsFolder: "./drizzle" });
      break;
    } catch (e) {
      const msg = String(e?.cause?.message ?? e?.message ?? e);
      if (attempt >= 6 || !/taking longer than expected|HTTP status 5\d\d|fetch failed|ECONNRESET|ETIMEDOUT/i.test(msg)) throw e;
      const wait = attempt * 5;
      console.log(`[migrate] database nog niet klaar (poging ${attempt}), opnieuw over ${wait}s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }
}
console.log("[migrate] database is up-to-date");
