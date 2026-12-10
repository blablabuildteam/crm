import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { roleOf } from "@/lib/roles";
import { db, schema } from "@/db";
import { checkMailDomain } from "@/lib/mailcheck";
import { autoLabels, mergeLabels, scoreCompany } from "@/lib/signals";

const { companies } = schema;

/** Labels en tier opnieuw berekenen (tier alleen als die niet handmatig is gezet). */
export async function recomputeCompany(id: string) {
  const d = db();
  const [co] = await d.select().from(companies).where(eq(companies.id, id));
  if (!co) return null;
  const labels = mergeLabels(co.labels ?? [], autoLabels(co));
  const { tier, reasons } = scoreCompany(co, labels);
  await d.update(companies).set({ labels, tierReasons: reasons, ...(co.tierManual ? {} : { tier }), updatedAt: sql`now()` }).where(eq(companies.id, id));
  // Rol (founder/CTO) invullen voor contacten die die nog niet hebben
  for (const c of await d.select().from(schema.contacts).where(and(eq(schema.contacts.companyId, id), isNull(schema.contacts.role)))) {
    await d.update(schema.contacts).set({ role: roleOf(c.title) }).where(eq(schema.contacts.id, c.id));
  }
  return { labels, tier: co.tierManual ? co.tier : tier };
}

/** DNS-mailcheck (max 1x per 14 dagen, tenzij force) + labels/tier voor een set bedrijven. */
export async function refreshSignals(ids: string[], opts: { force?: boolean } = {}) {
  if (!ids.length) return { checked: 0, updated: 0 };
  const d = db();
  const rows = await d.select().from(companies).where(inArray(companies.id, ids));
  let checked = 0;
  const queue = [...rows];
  const worker = async () => {
    for (let co = queue.shift(); co; co = queue.shift()) {
      const stale = !co.mailCheck || Date.now() - new Date(co.mailCheck.checkedAt).getTime() > 14 * 864e5;
      if (co.domain && (opts.force || stale)) {
        try {
          const mailCheck = await checkMailDomain(co.domain);
          await d.update(companies).set({ mailCheck }).where(eq(companies.id, co.id));
          checked++;
        } catch (e) { console.error("[signals] dns", co.domain, e); }
      }
      await recomputeCompany(co.id);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { checked, updated: rows.length };
}
