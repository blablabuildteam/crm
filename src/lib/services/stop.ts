import { and, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { db, schema } from "@/db";

const { enrollments, tasks, contacts } = schema;

/** Stopt alle lopende reeksen + open reeks-taken van één contact. */
export async function stopSequence(contactId: string, status: string) {
  const d = db();
  await d.update(enrollments).set({ status, nextSendAt: null })
    .where(and(eq(enrollments.contactId, contactId), inArray(enrollments.status, ["active", "waiting_task"])));
  await d.update(tasks).set({ status: "cancelled" })
    .where(and(eq(tasks.contactId, contactId), eq(tasks.status, "open"), isNotNull(tasks.enrollmentId)));
}

/**
 * Reageert de founder of de CTO, dan stoppen we bij het hele bedrijf:
 * nooit de collega nog een koude mail sturen terwijl er al een gesprek loopt.
 */
export async function stopCompany(contactId: string, status: string) {
  const d = db();
  await stopSequence(contactId, status);
  const [c] = await d.select({ companyId: contacts.companyId }).from(contacts).where(eq(contacts.id, contactId));
  if (!c?.companyId) return;
  const colleagues = await d.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.companyId, c.companyId), ne(contacts.id, contactId)));
  for (const col of colleagues) await stopSequence(col.id, "stopped_colleague");
}
