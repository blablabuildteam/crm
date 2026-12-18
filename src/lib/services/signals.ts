import { eq, inArray, sql } from "drizzle-orm";
import { roleOf } from "@/lib/roles";
import { db, schema } from "@/db";
import { checkMailDomain } from "@/lib/mailcheck";
import { checkSecurityTxt } from "@/lib/securitytxt";
import { autoLabels, mergeLabels, scoreCompany, factsFromFilters } from "@/lib/signals";

const { companies } = schema;

/** Labels en tier opnieuw berekenen (tier alleen als die niet handmatig is gezet). */
export async function recomputeCompany(id: string) {
  const d = db();
  let [co] = await d.select().from(companies).where(eq(companies.id, id));
  if (!co) return null;
  // Bedrijven van vóór de filterfeiten: haal omvang/stack/funding alsnog uit het filter van hun doelgroep.
  const e = (co.enrichment ?? {}) as Record<string, unknown>;
  if (!e.sizeRange && !e.stackFilter && !e.fundingWithinMonths) {
    const groups = await d.select({ f: schema.targetGroups.apolloFilters }).from(schema.targetGroupMembers)
      .innerJoin(schema.targetGroups, eq(schema.targetGroupMembers.targetGroupId, schema.targetGroups.id)).where(eq(schema.targetGroupMembers.companyId, id));
    const facts = Object.assign({}, ...groups.map((g) => factsFromFilters(g.f ?? {})));
    if (Object.keys(facts).length) {
      [co] = await d.update(companies).set({ enrichment: { ...e, ...facts } }).where(eq(companies.id, id)).returning();
    }
  }
  const labels = mergeLabels(co.labels ?? [], autoLabels(co));
  const { tier, reasons } = scoreCompany(co, labels);
  await d.update(companies).set({ labels, tierReasons: reasons, ...(co.tierManual ? {} : { tier }), updatedAt: sql`now()` }).where(eq(companies.id, id));
  // Rol (founder/CTO) opnieuw bepalen uit de functietitel (de regels worden af en toe aangescherpt)
  for (const c of await d.select().from(schema.contacts).where(eq(schema.contacts.companyId, id))) {
    const role = roleOf(c.title);
    if (role !== c.role) await d.update(schema.contacts).set({ role }).where(eq(schema.contacts.id, c.id));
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
      const txtStale = !co.securityTxt || Date.now() - new Date(co.securityTxt.checkedAt).getTime() > 14 * 864e5;
      if (co.domain && (opts.force || txtStale)) {
        const securityTxt = await checkSecurityTxt(co.domain).catch(() => null);
        if (securityTxt) await d.update(companies).set({ securityTxt }).where(eq(companies.id, co.id));
      }
      await recomputeCompany(co.id);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { checked, updated: rows.length };
}
