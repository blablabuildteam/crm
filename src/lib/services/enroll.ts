import { and, eq, inArray, isNotNull, notExists, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { writeOpener } from "@/lib/ai";
import { pickVariant } from "@/lib/variants";

const { campaigns, variants, enrollments, contacts, companies, targetGroups, targetGroupMembers, suppressions, events } = schema;

/**
 * Schrijft de volgende batch contacten uit de doelgroep in op de campagne:
 * suppressielijst check -> variant kiezen -> Claude-opener -> Apollo contact + sequence.
 * Respecteert campaign.dailyNewContactLimit.
 */
export async function enrollNextBatch(campaignId: string) {
  const d = db();
  const [campaign] = await d.select().from(campaigns).where(eq(campaigns.id, campaignId));
  if (!campaign) throw new Error("Campagne niet gevonden");
  if (campaign.status !== "active") return { enrolled: 0, skipped: "campagne niet actief" };
  if (!campaign.targetGroupId) throw new Error("Campagne heeft geen doelgroep");

  const emailAccountId = process.env.APOLLO_EMAIL_ACCOUNT_ID;
  if (!emailAccountId) throw new Error("APOLLO_EMAIL_ACCOUNT_ID ontbreekt (zie /settings)");
  const openerFieldId = process.env.APOLLO_OPENER_FIELD_ID; // custom field in Apollo, gebruikt als {{vibe_opener}}

  const [{ today }] = await d.select({ today: sql<number>`count(*)::int` }).from(enrollments)
    .where(and(eq(enrollments.campaignId, campaignId), sql`${enrollments.enrolledAt} > now() - interval '24 hours'`));
  const budget = Math.max(0, campaign.dailyNewContactLimit - today);
  if (budget === 0) return { enrolled: 0, skipped: "daglimiet bereikt" };

  const [group] = await d.select().from(targetGroups).where(eq(targetGroups.id, campaign.targetGroupId));
  const activeVariants = await d.select().from(variants).where(and(eq(variants.campaignId, campaignId), eq(variants.active, true), isNotNull(variants.apolloSequenceId)));
  if (!activeVariants.length) throw new Error("Geen actieve varianten met een Apollo-sequence");

  // Kandidaten: in doelgroep, e-mail geverifieerd, niet al ingeschreven in een campagne, niet gesuppressed, max 1 per bedrijf per batch.
  const candidates = await d.select({ contact: contacts, company: companies }).from(contacts)
    .innerJoin(companies, eq(contacts.companyId, companies.id))
    .innerJoin(targetGroupMembers, and(eq(targetGroupMembers.companyId, companies.id), eq(targetGroupMembers.targetGroupId, campaign.targetGroupId)))
    .where(and(
      isNotNull(contacts.email),
      eq(contacts.emailStatus, "verified"),
      inArray(contacts.stage, ["sourced"]),
      notExists(d.select({ x: sql`1` }).from(enrollments).where(eq(enrollments.contactId, contacts.id))),
      notExists(d.select({ x: sql`1` }).from(suppressions).where(or(eq(suppressions.email, contacts.email), eq(suppressions.domain, companies.domain)))),
    ))
    .limit(budget * 3);

  const seenCompanies = new Set<string>();
  const batch = candidates.filter(({ company }) => !seenCompanies.has(company.id) && seenCompanies.add(company.id)).slice(0, budget);

  // Huidige stats per variant voor de allocatie
  const stats = await Promise.all(activeVariants.map(async (v) => {
    const [r] = await d.select({
      sent: sql<number>`count(distinct ${enrollments.id})::int`,
      positives: sql<number>`count(distinct case when ${events.type} in ('positive_reply','meeting_booked') then ${enrollments.id} end)::int`,
    }).from(enrollments).leftJoin(events, eq(events.enrollmentId, enrollments.id)).where(eq(enrollments.variantId, v.id));
    return { id: v.id, sent: r.sent, positives: r.positives };
  }));

  let enrolled = 0;
  const failures: string[] = [];
  for (const { contact, company } of batch) {
    const variantId = pickVariant(stats);
    const variant = activeVariants.find((v) => v.id === variantId)!;
    const [enr] = await d.insert(enrollments).values({ contactId: contact.id, campaignId, variantId }).returning();
    try {
      let opener: string | null = null;
      if (variant.personalizationPrompt) {
        const o = await writeOpener({
          company, contact: { firstName: contact.firstName, title: contact.title },
          targetGroupAngle: group?.angle, variantInstruction: variant.personalizationPrompt,
        });
        opener = o.confidence === "low" ? null : o.opener;
      }
      const apolloContactId = contact.apolloContactId ?? (await apollo.createContact({
        first_name: contact.firstName, last_name: contact.lastName, email: contact.email!, title: contact.title,
        organization_name: company.name, website_url: company.domain,
        typed_custom_fields: openerFieldId && opener ? { [openerFieldId]: opener } : undefined,
      })).id;
      if (contact.apolloContactId && openerFieldId && opener) {
        await apollo.updateContact(apolloContactId, { typed_custom_fields: { [openerFieldId]: opener } });
      }
      await apollo.addToSequence(variant.apolloSequenceId!, [apolloContactId], emailAccountId);
      await d.update(contacts).set({ apolloContactId, stage: "contacted", updatedAt: sql`now()` }).where(eq(contacts.id, contact.id));
      await d.update(enrollments).set({ status: "pushed", personalizedOpener: opener }).where(eq(enrollments.id, enr.id));
      stats.find((s) => s.id === variantId)!.sent++;
      enrolled++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failures.push(`${contact.email}: ${msg}`);
      await d.update(enrollments).set({ status: "failed", error: msg }).where(eq(enrollments.id, enr.id));
    }
  }
  return { enrolled, failures };
}
