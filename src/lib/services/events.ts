import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { classifyReply } from "@/lib/ai";
import { notifySlack, crmUrl } from "@/lib/slack";
import { stopCompany, stopSequence } from "./stop";
import { onFreeScanMeeting } from "./freescan";

const { events, contacts, companies, replyClassifications, suppressions, enrollments, variants } = schema;
type EventType = (typeof schema.eventTypeEnum.enumValues)[number];
type Stage = (typeof schema.stageEnum.enumValues)[number];

const STAGE_ORDER: Stage[] = ["sourced", "contacted", "engaged", "positive", "vibe_check", "proposal", "won"];

/** Zet een contact (en bedrijf) alleen vooruit in de funnel, nooit terug. */
export async function advanceStage(contactId: string, to: Stage) {
  const d = db();
  const [c] = await d.select().from(contacts).where(eq(contacts.id, contactId));
  if (!c) return;
  const forward = STAGE_ORDER.indexOf(to) > STAGE_ORDER.indexOf(c.stage) || to === "do_not_contact" || to === "lost";
  if (!forward || c.stage === "do_not_contact") return;
  await d.update(contacts).set({ stage: to, updatedAt: sql`now()` }).where(eq(contacts.id, contactId));
  if (c.companyId) {
    const [co] = await d.select().from(companies).where(eq(companies.id, c.companyId));
    if (co && STAGE_ORDER.indexOf(to) > STAGE_ORDER.indexOf(co.stage)) {
      await d.update(companies).set({ stage: to, updatedAt: sql`now()` }).where(eq(companies.id, co.id));
    }
  }
}

/** Legt een event vast. Geeft null terug als het al bestond (dedupe op source+externalId). */
export async function recordEvent(e: {
  contactId: string | null; type: EventType; source: string; externalId?: string;
  enrollmentId?: string | null; payload?: Record<string, unknown>; occurredAt?: Date;
}) {
  const d = db();
  let companyId: string | null = null;
  if (e.contactId) {
    const [c] = await d.select({ companyId: contacts.companyId }).from(contacts).where(eq(contacts.id, e.contactId));
    companyId = c?.companyId ?? null;
  }
  const rows = await d.insert(events).values({
    contactId: e.contactId, companyId, type: e.type, source: e.source, externalId: e.externalId ?? null,
    enrollmentId: e.enrollmentId ?? null, payload: e.payload, occurredAt: e.occurredAt ?? new Date(),
  }).onConflictDoNothing().returning();
  const row = rows[0] ?? null;
  if (row && e.contactId) {
    if (e.type === "clicked" || e.type === "replied" || e.type === "linkedin_reply" || e.type === "scan_completed") await advanceStage(e.contactId, "engaged");
    if (e.type === "meeting_booked") await advanceStage(e.contactId, "vibe_check");
    if (e.type === "unsubscribed" || e.type === "spam_complaint" || e.type === "bounced") {
      const [c] = await d.select().from(contacts).where(eq(contacts.id, e.contactId));
      if (c?.email) await d.insert(suppressions).values({ email: c.email, reason: e.type === "bounced" ? "bounce" : e.type === "spam_complaint" ? "complaint" : "unsubscribe" });
      if (e.type !== "bounced") await advanceStage(e.contactId, "do_not_contact");
    }
  }
  return row;
}

async function contactContext(contactId: string) {
  const d = db();
  const [row] = await d.select({ contact: contacts, company: companies }).from(contacts)
    .leftJoin(companies, eq(contacts.companyId, companies.id)).where(eq(contacts.id, contactId));
  const [enr] = await d.select({ variantKey: variants.key, variantName: variants.name }).from(enrollments)
    .innerJoin(variants, eq(enrollments.variantId, variants.id)).where(eq(enrollments.contactId, contactId)).limit(1);
  return { ...row, variant: enr };
}

/**
 * Verwerkt een reply met tekst: classificeren met Claude, juiste vervolg-events, Slack bij positief.
 */
export async function handleReply(input: { contactId: string; text: string; subject?: string; source: string; externalId?: string; enrollmentId?: string | null }) {
  const d = db();
  // Altijd eerst stoppen, ook als de classificatie hierna misgaat (of al eerder verwerkt is).
  await stopSequence(input.contactId, "replied");
  const ev = await recordEvent({ contactId: input.contactId, type: "replied", source: input.source, externalId: input.externalId, enrollmentId: input.enrollmentId, payload: { text: input.text.slice(0, 5000), subject: input.subject } });
  if (!ev) return null; // al verwerkt
  const ctx = await contactContext(input.contactId);
  const cls = await classifyReply(input.text, { subject: input.subject, companyName: ctx.company?.name })
    .catch(async (err) => { await stopCompany(input.contactId, "replied"); throw err; }); // geen label: veilig kiezen
  await d.insert(replyClassifications).values({ eventId: ev.id, label: cls.label, confidence: cls.confidence, summary: cls.summary, suggestedNextStep: cls.suggested_next_step, reason: cls.reason === "none" ? null : cls.reason });
  // Afwezig of verkeerde persoon: de collega (founder/CTO) loopt gewoon door. Anders stopt het hele bedrijf.
  if (cls.label === "ooo" || cls.label === "wrong_person") await stopSequence(input.contactId, "replied");
  else await stopCompany(input.contactId, "replied");

  if (cls.label === "positive") {
    await recordEvent({ contactId: input.contactId, type: "positive_reply", source: "ai", externalId: `${ev.id}:positive`, enrollmentId: input.enrollmentId });
    await advanceStage(input.contactId, "positive");
    await notifySlack("acquisitie", `:fire: *Positieve reply* van ${ctx.contact?.firstName ?? ""} ${ctx.contact?.lastName ?? ""} (${ctx.company?.name ?? "?"})`, {
      Functie: ctx.contact?.title, Samenvatting: cls.summary, "Volgende stap": cls.suggested_next_step,
      Variant: ctx.variant ? `${ctx.variant.variantKey} – ${ctx.variant.variantName}` : null,
    }, crmUrl(`/people/${input.contactId}`));
  } else if (cls.label === "unsubscribe") {
    await recordEvent({ contactId: input.contactId, type: "unsubscribed", source: "ai", externalId: `${ev.id}:unsub` });
  } else if (cls.label === "not_interested") {
    await recordEvent({ contactId: input.contactId, type: "negative_reply", source: "ai", externalId: `${ev.id}:neg` });
  } else if (cls.label === "ooo") {
    await recordEvent({ contactId: input.contactId, type: "ooo", source: "ai", externalId: `${ev.id}:ooo` });
  }
  return cls;
}

/** Vibe check ingepland (bijv. via Cal.com/Calendly webhook of handmatig). */
export async function handleMeetingBooked(input: { email: string; startsAt?: string; source: string; externalId?: string; payload?: Record<string, unknown> }) {
  const d = db();
  const [c] = await d.select().from(contacts).where(eq(contacts.email, input.email.trim().toLowerCase())).limit(1);
  // Geboekt = gesprek loopt: niemand bij dit bedrijf krijgt nog een opvolgmail.
  if (c) await stopCompany(c.id, "replied");
  const ev = await recordEvent({ contactId: c?.id ?? null, type: "meeting_booked", source: input.source, externalId: input.externalId, enrollmentId: c ? await findEnrollment(c.id) : null, payload: { ...input.payload, startsAt: input.startsAt, email: input.email } });
  if (!ev) return;
  if (ev.companyId) await onFreeScanMeeting(ev.companyId, input.startsAt);
  const ctx = c ? await contactContext(c.id) : null;
  await notifySlack("vibecheck", `:calendar: *Vibe check ingepland* met ${ctx?.contact ? `${ctx.contact.firstName ?? ""} ${ctx.contact.lastName ?? ""}` : input.email}${ctx?.company ? ` (${ctx.company.name})` : ""}`, {
    Wanneer: input.startsAt, Variant: ctx?.variant ? `${ctx.variant.variantKey} – ${ctx.variant.variantName}` : null,
    Bron: c ? "outbound" : "onbekend contact (inbound?)",
  }, c ? crmUrl(`/people/${c.id}`) : undefined);
  await notifySlack("acquisitie", `:white_check_mark: Nieuwe vibe check geboekt: ${ctx?.company?.name ?? input.email}`);
}

export async function findContactByApolloId(apolloContactId: string) {
  const [c] = await db().select().from(contacts).where(eq(contacts.apolloContactId, apolloContactId));
  return c ?? null;
}

export async function findEnrollment(contactId: string, apolloSequenceId?: string) {
  const d = db();
  const q = d.select({ id: enrollments.id }).from(enrollments).innerJoin(variants, eq(enrollments.variantId, variants.id));
  const [e] = await (apolloSequenceId
    ? q.where(and(eq(enrollments.contactId, contactId), eq(variants.apolloSequenceId, apolloSequenceId)))
    : q.where(eq(enrollments.contactId, contactId))).limit(1);
  return e?.id ?? null;
}
