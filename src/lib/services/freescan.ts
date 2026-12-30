import { and, desc, eq, like, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addBusinessDays } from "@/lib/schedule";
import { AGENDA_URL, resultMail, toMeeting } from "@/lib/freescan";
import { addFollowupTask } from "./tasks";

const { companies, contacts, events, tasks } = schema;
type Company = typeof companies.$inferSelect;

/** Alle taken van deze route beginnen zo, zodat we ze kunnen opruimen zodra er iets gebeurt. */
const PREFIX = "Gratis scan: ";
const REQUEST_PREFIX = "Pre-scan aangevraagd: ";

export async function meetingsOf(companyId: string) {
  const rows = await db().select({ occurredAt: events.occurredAt, payload: events.payload }).from(events)
    .where(and(eq(events.companyId, companyId), eq(events.type, "meeting_booked"))).orderBy(desc(events.occurredAt)).limit(20);
  return rows.map(toMeeting);
}

/** De open taken van de vorige stap vervallen: je ziet in Vandaag alleen wat nu nog moet. */
export async function closeFreeScanTasks(companyId: string) {
  await db().update(tasks).set({ status: "cancelled" })
    .where(and(eq(tasks.companyId, companyId), eq(tasks.status, "open"), or(like(tasks.title, `${PREFIX}%`), like(tasks.title, `${REQUEST_PREFIX}%`))));
}

async function requester(co: Company) {
  if (!co.websiteRequest) return null;
  const [c] = await db().select({ id: contacts.id }).from(contacts).where(eq(contacts.email, co.websiteRequest.email)).limit(1);
  return c?.id ?? null;
}

/** Uitslag binnen: eerst bespreken, dan twee keer netjes opvolgen. Staat het gesprek al, dan alleen voorbereiden. */
export async function planResultFollowup(co: Company, summary: string) {
  const r = co.websiteRequest;
  if (!r) return;
  await closeFreeScanTasks(co.id);
  const contactId = await requester(co);
  const meetings = (await meetingsOf(co.id)).filter((m) => m.at >= new Date(r.at));
  const base = { contactId, companyId: co.id };
  if (meetings.length) {
    await planAfterMeeting(co, meetings[0].startsAt, summary);
    return;
  }
  await addFollowupTask({ ...base, dueAt: new Date(), title: `${PREFIX}uitslag bespreken met ${r.name} (${summary}, lees eerst het rapport)`, body: resultMail(co).body });
  await addFollowupTask({
    ...base, dueAt: addBusinessDays(new Date(), 3), title: `${PREFIX}nog geen gesprek met ${r.name}, bel of stuur dit`,
    body: `Hoi ${r.name.trim().split(/\s+/)[0]},\n\nDe uitslag van ${r.domain} ligt nog klaar. Zullen we er deze week 30 minuten naar kijken?\n\n${AGENDA_URL}\n\nGroet,`,
  });
  await addFollowupTask({
    ...base, dueAt: addBusinessDays(new Date(), 8), title: `${PREFIX}laatste bericht aan ${r.name}, daarna afsluiten`,
    body: `Hoi ${r.name.trim().split(/\s+/)[0]},\n\nIk heb je nog niet gesproken over de uitslag van ${r.domain}. Komt het nu niet uit, dan sluit ik het voor nu. Wil je het later alsnog bespreken, dan kan dat altijd.\n\n${AGENDA_URL}\n\nGroet,`,
  });
}

async function planAfterMeeting(co: Company, startsAt: Date | null, summary?: string) {
  const r = co.websiteRequest!;
  const contactId = await requester(co);
  const now = new Date();
  const upcoming = startsAt && startsAt > now;
  if (upcoming) {
    await addFollowupTask({
      contactId, companyId: co.id, dueAt: now, title: `${PREFIX}gesprek met ${r.name} voorbereiden`,
      body: [summary && `Uitslag: ${summary}`, co.vibeCheck?.headline, co.vibeCheck?.reportUrl && `Rapport: ${co.vibeCheck.reportUrl}`, "Kies de twee of drie punten die voor hun bedrijf tellen, en één volgende stap."].filter(Boolean).join("\n"),
    });
  }
  await addFollowupTask({
    contactId, companyId: co.id, dueAt: addBusinessDays(upcoming ? startsAt : now, 1), title: `${PREFIX}doorpakken met ${r.name}`,
    body: "Hoe ging het gesprek? Stuur een voorstel voor de Vibe Check of het oplossen, of sluit de aanvraag af op de bedrijfspagina.",
  });
}

/** Gesprek geboekt (agenda of handmatig). Vóór de uitslag doen we niets: dan plant de uitslag zelf de vervolgstap. */
export async function onFreeScanMeeting(companyId: string, startsAt?: string | null) {
  const [co] = await db().select().from(companies).where(eq(companies.id, companyId));
  const r = co?.websiteRequest;
  if (r?.kind !== "prescan" || co.vibeCheckRun || !co.vibeCheckAt || co.vibeCheckAt <= new Date(r.at)) return;
  if (["proposal", "won", "lost", "do_not_contact"].includes(co.stage)) return;
  await closeFreeScanTasks(companyId);
  const at = startsAt ? new Date(startsAt) : null;
  await planAfterMeeting(co, at && !Number.isNaN(at.getTime()) ? at : null);
}

/** Voorstel gestuurd of afgevallen, met één klik. */
export async function closeFreeScan(companyId: string, stage: "proposal" | "lost", by: string) {
  const d = db();
  const [co] = await d.select().from(companies).where(eq(companies.id, companyId));
  if (co?.websiteRequest?.kind !== "prescan") throw new Error("Dit bedrijf heeft geen gratis scan.");
  if (co.stage === stage) return;
  await d.update(companies).set({ stage, updatedAt: sql`now()` }).where(eq(companies.id, companyId));
  await d.insert(events).values({ companyId, type: "stage_change", source: "manual", payload: { stage, from: co.stage, by } });
  await closeFreeScanTasks(companyId);
  if (stage === "proposal") {
    await addFollowupTask({ contactId: await requester(co), companyId, dueAt: addBusinessDays(new Date(), 3), title: `Voorstel opvolgen bij ${co.websiteRequest.name}`, body: "Is het voorstel gelezen? Bel even, dat werkt beter dan nog een mail." });
  }
}
