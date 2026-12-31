import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Voert fn alleen uit als niemand anders dezelfde lock heeft (bv. twee mail-crons die elkaar overlappen).
 * De lock verloopt vanzelf na ttlSeconds, zodat een gecrashte run niets blijvend blokkeert.
 */
export async function withLock<T>(name: string, ttlSeconds: number, fn: () => Promise<T>): Promise<{ ran: true; result: T } | { ran: false }> {
  const r = await db().execute(sql`
    insert into locks (name, until) values (${name}, now() + make_interval(secs => ${ttlSeconds}))
    on conflict (name) do update set until = excluded.until where locks.until < now()
    returning name`);
  if (!r.rows.length) return { ran: false };
  try {
    return { ran: true, result: await fn() };
  } finally {
    await db().execute(sql`delete from locks where name = ${name}`);
  }
}
