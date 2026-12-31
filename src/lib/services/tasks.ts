import { and, eq, isNotNull, lte, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addBusinessDays, render } from "@/lib/schedule";
import { buildVars, colleagueOf } from "@/lib/vars";
import { advanceStage, recordEvent } from "./events";
import { stopSequence, stopCompany } from "./stop";
export { stopSequence, stopCompany };

const { tasks, enrollments, variantSteps, contacts, companies, campaigns, variants } = schema;

export const CHANNELS: Record<string, { label: string; short: string }> = {
  email: { label: "Mail", short: "✉︎" },
  linkedin_visit: { label: "LinkedIn: profiel bekijken + volgen", short: "in·bezoek" },
  linkedin_connect: { label: "LinkedIn: connectieverzoek", short: "in·connect" },
  linkedin_dm: { label: "LinkedIn: bericht (als geconnect)", short: "in·DM" },
  call: { label: "Bellen", short: "☎︎" },
};

/** Zet LinkedIn-/belstappen die aan de beurt zijn om in taken op de pagina Vandaag. */
export async function materializeTasks(now = new Date()) {
  const d = db();
  const due = await d.select({ e: enrollments, s: variantSteps, c: contacts, co: companies, liTiers: campaigns.linkedinTiers }).from(enrollments)
    .innerJoin(campaigns, eq(campaigns.id, enrollments.campaignId))
    .innerJoin(variantSteps, and(eq(variantSteps.variantId, enrollments.variantId), eq(variantSteps.stepNo, enrollments.nextStepNo)))
    .innerJoin(contacts, eq(contacts.id, enrollments.contactId))
    .leftJoin(companies, eq(companies.id, contacts.companyId))
    .innerJoin(variants, eq(variants.id, enrollments.variantId))
    .where(and(eq(enrollments.status, "active"), isNotNull(enrollments.nextSendAt), lte(enrollments.nextSendAt, now), ne(variantSteps.channel, "email"),
      eq(campaigns.status, "active"), eq(variants.active, true)));
  let skipped = 0;
  for (const { e, s, c, co, liTiers } of due) {
    // LinkedIn alleen voor de gekozen tiers: anders deze stap overslaan en door met de volgende (mail)
    if (s.channel.startsWith("linkedin") && liTiers.length && !liTiers.includes(co?.tier ?? "")) {
      await scheduleAfter(e.id, s.stepNo, now);
      skipped++;
      continue;
    }
    // DM zonder connectie heeft geen zin: dan wordt het een tweede connect-poging met notitie
    const kind = s.channel === "linkedin_dm" && c.linkedinStatus !== "connected" ? "linkedin_connect" : s.channel;
    await d.insert(tasks).values({
      contactId: c.id, companyId: co?.id, enrollmentId: e.id, stepNo: s.stepNo, kind,
      title: CHANNELS[kind]?.label ?? kind, body: render(s.body ?? "", buildVars(c, co, e.hookSnapshot, await colleagueOf(c))), dueAt: now,
    }).onConflictDoUpdate({
      // Eerder geannuleerd (bv. na een afwezigheidsmelding) en nu weer aan de beurt: de taak gaat weer open.
      target: [tasks.enrollmentId, tasks.stepNo], set: { status: "open", dueAt: now, kind },
      setWhere: sql`${tasks.status} = 'cancelled'`,
    });
    await d.update(enrollments).set({ status: "waiting_task", nextSendAt: null }).where(eq(enrollments.id, e.id));
  }
  return { created: due.length - skipped, skipped };
}

const EVENT_FOR: Record<string, (typeof schema.eventTypeEnum.enumValues)[number] | null> = {
  linkedin_visit: "linkedin_visit", linkedin_connect: "linkedin_request", linkedin_dm: "linkedin_message", call: "note", followup: null,
};

/**
 * Taak afronden. outcome: done | connected | replied | skipped | no_profile
 * Daarna gaat de reeks verder met de volgende stap (of stopt bij een reply).
 */
export async function completeTask(taskId: string, outcome: string) {
  const d = db();
  const [t] = await d.select().from(tasks).where(eq(tasks.id, taskId));
  if (!t || t.status !== "open") return;
  await d.update(tasks).set({ status: outcome === "skipped" || outcome === "no_profile" ? "skipped" : "done", outcome, doneAt: new Date() }).where(eq(tasks.id, taskId));

  if (t.contactId && outcome !== "skipped" && outcome !== "no_profile") {
    const ev = EVENT_FOR[t.kind];
    if (ev) await recordEvent({ contactId: t.contactId, type: ev, source: "manual", externalId: `task:${t.id}`, enrollmentId: t.enrollmentId, payload: { text: t.body?.slice(0, 1000) } });
    const status = { linkedin_visit: "visited", linkedin_connect: "requested", linkedin_dm: "messaged" }[t.kind as string];
    if (status) await d.update(contacts).set({ linkedinStatus: status }).where(and(eq(contacts.id, t.contactId), sql`coalesce(${contacts.linkedinStatus}, '') not in ('connected','replied')`));
  }
  if (t.contactId && outcome === "connected") {
    await d.update(contacts).set({ linkedinStatus: "connected" }).where(eq(contacts.id, t.contactId));
    await recordEvent({ contactId: t.contactId, type: "linkedin_connected", source: "manual", externalId: `connected:${t.contactId}`, enrollmentId: t.enrollmentId });
  }
  if (t.contactId && outcome === "replied") {
    await d.update(contacts).set({ linkedinStatus: "replied" }).where(eq(contacts.id, t.contactId));
    await recordEvent({ contactId: t.contactId, type: "linkedin_reply", source: "manual", externalId: `lireply:${t.id}`, enrollmentId: t.enrollmentId });
    await stopCompany(t.contactId, "replied");
    return;
  }
  if (t.enrollmentId && t.stepNo) await scheduleAfter(t.enrollmentId, t.stepNo);
}

/** Na een afgeronde stap: volgende stap inplannen of de reeks afronden. */
export async function scheduleAfter(enrollmentId: string, stepNo: number, from = new Date()) {
  const d = db();
  const [e] = await d.select().from(enrollments).where(eq(enrollments.id, enrollmentId));
  if (!e || !["active", "waiting_task"].includes(e.status)) return;
  const [next] = await d.select().from(variantSteps).where(and(eq(variantSteps.variantId, e.variantId), eq(variantSteps.stepNo, stepNo + 1)));
  await d.update(enrollments).set(next
    ? { status: "active", nextStepNo: next.stepNo, nextSendAt: addBusinessDays(from, Math.max(0, next.delayDays)) }
    : { status: "finished", nextStepNo: null, nextSendAt: null }).where(eq(enrollments.id, enrollmentId));
}

export async function addFollowupTask(input: { contactId?: string | null; companyId?: string | null; title: string; body?: string; dueAt?: Date }) {
  await db().insert(tasks).values({ kind: "followup", contactId: input.contactId ?? null, companyId: input.companyId ?? null, title: input.title, body: input.body, dueAt: input.dueAt ?? new Date() });
}

export { advanceStage };
