import { and, eq, inArray, isNotNull, notExists, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { pickVariant } from "@/lib/variants";
import { colleagueOf, ensureRefCode, usedVars } from "@/lib/vars";
import { addBusinessDays } from "@/lib/schedule";
import { withLock } from "@/lib/lock";
import { SECURITY_PATTERN } from "@/lib/exclusions";

const { campaigns, variants, variantSteps, enrollments, contacts, companies, targetGroupMembers, suppressions, events, mailboxes } = schema;

/**
 * Schrijft de volgende batch contacten uit de doelgroep in op de campagne:
 * suppressielijst check -> variant kiezen -> mens-geschreven hook naar Apollo ({{vibe_hook}}) -> sequence.
 * Respecteert campaign.dailyNewContactLimit.
 */
export async function enrollNextBatch(campaignId: string) {
  const r = await withLock("enroll", 240, () => enrollLocked(campaignId));
  return r.ran ? r.result : { enrolled: 0, skipped: "er loopt al een inschrijving, probeer het zo opnieuw" };
}

async function enrollLocked(campaignId: string) {
  const d = db();
  const [campaign] = await d.select().from(campaigns).where(eq(campaigns.id, campaignId));
  if (!campaign) throw new Error("Campagne niet gevonden");
  if (campaign.status !== "active") return { enrolled: 0, skipped: "campagne niet actief" };
  if (!campaign.targetGroupId) throw new Error("Campagne heeft geen doelgroep");

  const emailAccountId = process.env.APOLLO_EMAIL_ACCOUNT_ID;
  const hookFieldId = process.env.APOLLO_HOOK_FIELD_ID ?? process.env.APOLLO_OPENER_FIELD_ID; // Apollo custom field "vibe_hook"

  const [{ today }] = await d.select({ today: sql<number>`count(*)::int` }).from(enrollments)
    .where(and(eq(enrollments.campaignId, campaignId), sql`${enrollments.enrolledAt} > now() - interval '24 hours'`));
  const budget = Math.max(0, campaign.dailyNewContactLimit - today);
  if (budget === 0) return { enrolled: 0, skipped: "daglimiet bereikt" };

  const candidatesV = await d.select().from(variants).where(and(eq(variants.campaignId, campaignId), eq(variants.active, true)));
  const allSteps = candidatesV.length ? await d.select().from(variantSteps).where(inArray(variantSteps.variantId, candidatesV.map((v) => v.id))) : [];
  const withStep1 = new Set(allSteps.filter((s) => s.stepNo === 1).map((s) => s.variantId));
  const needs = new Map(candidatesV.map((v) => [v.id, usedVars(v.subject, ...allSteps.filter((s) => s.variantId === v.id).flatMap((s) => [s.subject, s.body]))]));
  const activeVariants = candidatesV.filter((v) => (v.sendVia === "apollo" ? !!v.apolloSequenceId && !!emailAccountId : withStep1.has(v.id)));
  if (!activeVariants.length) throw new Error("Geen verzendklare varianten (Gmail: stap 1 ontbreekt; Apollo: sequence-ID of APOLLO_EMAIL_ACCOUNT_ID ontbreekt)");
  // Mailboxen: de campagne kiest er één, of het CRM verdeelt over alle actieve (minst belaste eerst).
  const activeBoxes = await d.select().from(mailboxes).where(eq(mailboxes.active, true));
  const boxes = campaign.mailboxId ? activeBoxes.filter((m) => m.id === campaign.mailboxId) : activeBoxes;
  if (activeVariants.some((v) => v.sendVia !== "apollo") && !boxes.length) throw new Error(campaign.mailboxId ? "De gekozen mailbox van deze campagne staat niet (meer) aan (Instellingen)" : "Koppel eerst een Gmail-adres (Instellingen)");
  const load = new Map(boxes.map((m) => [m.id, 0]));
  if (boxes.length > 1) for (const r of await d.select({ id: enrollments.mailboxId, n: sql<number>`count(*)::int` }).from(enrollments)
    .where(and(eq(enrollments.status, "active"), inArray(enrollments.mailboxId, boxes.map((m) => m.id)))).groupBy(enrollments.mailboxId)) load.set(r.id!, r.n);
  const allRequireHook = activeVariants.every((v) => v.requiresHook);

  // Kandidaten: in doelgroep, e-mail geverifieerd, niet al ingeschreven, niet gesuppressed,
  // en geen bedrijf waar al een gesprek loopt (reply, zelfscan of verder in de funnel).
  const candidates = await d.select({ contact: contacts, company: companies }).from(contacts)
    .innerJoin(companies, eq(contacts.companyId, companies.id))
    .innerJoin(targetGroupMembers, and(eq(targetGroupMembers.companyId, companies.id), eq(targetGroupMembers.targetGroupId, campaign.targetGroupId)))
    .where(and(
      isNotNull(contacts.email),
      eq(contacts.emailStatus, "verified"),
      inArray(contacts.stage, ["sourced"]),
      allRequireHook ? isNotNull(contacts.hook) : undefined,
      notExists(d.select({ x: sql`1` }).from(enrollments).where(eq(enrollments.contactId, contacts.id))),
      notExists(d.select({ x: sql`1` }).from(suppressions).where(or(
        eq(suppressions.email, sql`lower(${contacts.email})`), eq(suppressions.domain, companies.domain),
        eq(suppressions.domain, sql`split_part(lower(${contacts.email}), '@', 2)`)))),
      // Bedrijf zelf al verder in de funnel (klant, gesprek, afgemeld): nooit koud mailen.
      notInArray(companies.stage, ["positive", "vibe_check", "proposal", "won", "lost", "do_not_contact"]),
      // Vangnet: security-/pentestbedrijven nooit, ook als ze via een andere weg binnenkwamen.
      sql`not (coalesce(${companies.name}, '') || ' ' || coalesce(${companies.industry}, '') || ' ' || coalesce(${companies.enrichment}->>'keywords', '') || ' ' || coalesce(${companies.enrichment}->>'description', '')) ~* ${SECURITY_PATTERN}`,
      sql`not exists (select 1 from contacts c2 left join enrollments e2 on e2.contact_id = c2.id where c2.company_id = ${companies.id}
        and (e2.status in ('replied','scanned','stopped_colleague') or c2.stage in ('positive','vibe_check','proposal','won','lost','do_not_contact')))`,
    ))
    .limit(budget * 3);

  // Per bedrijf max één founder/CEO en één CTO/tech per batch (founder_tech telt als allebei)
  // Is er naast een "Co-founder & CTO" ook een founder/CEO, dan is de CTO hier "tech" en de CEO "founder".
  const candCompanyIds = [...new Set(candidates.map((x) => x.company.id))];
  const rolesAt = new Map<string, Set<string>>();
  if (candCompanyIds.length) for (const r of await d.select({ co: contacts.companyId, role: contacts.role }).from(contacts).where(inArray(contacts.companyId, candCompanyIds))) {
    rolesAt.set(r.co!, (rolesAt.get(r.co!) ?? new Set()).add(r.role ?? ""));
  }
  const effRole = (c: typeof contacts.$inferSelect) => (c.role === "founder_tech" && rolesAt.get(c.companyId ?? "")?.has("founder") ? "tech" : c.role);
  const roleKeyOf = (r: string | null) => (r === "tech" ? ["tech"] : r === "founder" ? ["founder"] : r === "founder_tech" ? ["founder", "tech"] : ["other"]);
  const roleKey = (c: typeof contacts.$inferSelect) => roleKeyOf(effRole(c));
  const taken = new Set<string>();
  const batch = candidates.filter(({ contact, company }) => {
    const keys = roleKey(contact).map((k) => `${company.id}:${k}`);
    if (keys.some((k) => taken.has(k))) return false;
    keys.forEach((k) => taken.add(k));
    return true;
  }).slice(0, budget);
  // Bedrijven waar al iemand loopt: de tweede persoon start later (gespreid, niet op dezelfde ochtend)
  const companyRows = await d.select({ id: contacts.companyId, mb: enrollments.mailboxId }).from(enrollments).innerJoin(contacts, eq(contacts.id, enrollments.contactId))
    .where(inArray(contacts.companyId, batch.map((b) => b.company.id).concat(["00000000-0000-0000-0000-000000000000"])));
  const companiesWithEnrollment = new Set(companyRows.map((r) => r.id));
  // Collega's bij hetzelfde bedrijf krijgen mail van dezelfde afzender ("ik mailde je collega")
  const mailboxOfCompany = new Map(companyRows.filter((r) => r.mb).map((r) => [r.id!, r.mb!]));
  const pickMailbox = (companyId: string) => {
    const prev = mailboxOfCompany.get(companyId);
    const id = prev && activeBoxes.some((m) => m.id === prev) ? prev : [...load.entries()].sort((a, b) => a[1] - b[1])[0][0];
    load.set(id, (load.get(id) ?? 0) + 1); // telt per persoon, net als de bestaande inschrijvingen
    mailboxOfCompany.set(companyId, id);
    return id;
  };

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
    // Variant past bij deze lead als de tier klopt en elke gebruikte {{variabele}} een waarde heeft
    const colleague = await colleagueOf(contact);
    const have: Record<string, unknown> = {
      colleague_first_name: colleague?.firstName,
      first_name: contact.firstName, company: company.name, city: contact.city ?? company.city, domain: company.domain,
      vibe_hook: contact.hook, mail_finding: company.mailCheck?.finding, securitytxt_finding: company.securityTxt?.finding, trigger: company.trigger, scan_link: true, last_name: contact.lastName,
    };
    const eligible = stats.filter((st) => {
      const v = activeVariants.find((x) => x.id === st.id)!;
      if (v.requiresHook && !contact.hook) return false;
      if (v.tiers.length && !v.tiers.includes(company.tier ?? "")) return false;
      if (v.roles.length && !roleKey(contact).some((r) => v.roles.includes(r))) return false;
      return [...(needs.get(v.id) ?? [])].every((k) => !!have[k]);
    });
    if (!eligible.length) continue;
    const variantId = pickVariant(eligible);
    const variant = activeVariants.find((v) => v.id === variantId)!;
    if (variant.sendVia !== "apollo") {
      await ensureRefCode(contact);
      // CRM verstuurt zelf: inplannen; sendDue() verstuurt binnen het venster in een menselijk tempo.
      // Tweede persoon bij hetzelfde bedrijf: 2 werkdagen later, zodat ze niet tegelijk een mail krijgen.
      const second = companiesWithEnrollment.has(company.id);
      companiesWithEnrollment.add(company.id);
      const inserted = await d.insert(enrollments).values({
        contactId: contact.id, campaignId, variantId, hookSnapshot: contact.hook, status: "active", mailboxId: pickMailbox(company.id),
        nextStepNo: 1, nextSendAt: second ? addBusinessDays(new Date(), 2) : new Date(Date.now() + Math.floor(Math.random() * 90) * 60 * 1000),
      }).onConflictDoNothing().returning({ id: enrollments.id });
      if (!inserted.length) continue;
      stats.find((st) => st.id === variantId)!.sent++;
      enrolled++;
      continue;
    }
    const [enr] = await d.insert(enrollments).values({ contactId: contact.id, campaignId, variantId, hookSnapshot: contact.hook }).returning();
    try {
      const fields = hookFieldId && contact.hook ? { [hookFieldId]: contact.hook } : undefined;
      const apolloContactId = contact.apolloContactId ?? (await apollo.createContact({
        first_name: contact.firstName, last_name: contact.lastName, email: contact.email!, title: contact.title,
        organization_name: company.name, website_url: company.domain, typed_custom_fields: fields,
      })).id;
      if (contact.apolloContactId && fields) await apollo.updateContact(apolloContactId, { typed_custom_fields: fields });
      await apollo.addToSequence(variant.apolloSequenceId!, [apolloContactId], emailAccountId!);
      await d.update(contacts).set({ apolloContactId, stage: "contacted", updatedAt: sql`now()` }).where(eq(contacts.id, contact.id));
      await d.update(enrollments).set({ status: "pushed" }).where(eq(enrollments.id, enr.id));
      stats.find((st) => st.id === variantId)!.sent++;
      enrolled++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failures.push(`${contact.email}: ${msg}`);
      await d.update(enrollments).set({ status: "failed", error: msg }).where(eq(enrollments.id, enr.id));
    }
  }
  return { enrolled, failures };
}
