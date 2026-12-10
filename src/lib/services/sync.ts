import { isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { recordEvent, findContactByApolloId, findEnrollment } from "./events";
import { notifySlack, crmUrl } from "@/lib/slack";

/**
 * Haalt verzonden mails + tracking uit Apollo voor alle sequences die aan varianten hangen
 * en zet ze om in events. Apollo geeft geen reply-tekst via deze endpoint: replies komen
 * als 'replied' binnen en worden in het CRM (of via de inbound webhook) geclassificeerd.
 */
export async function syncApollo(maxPages = 5) {
  const d = db();
  const seqs = await d.selectDistinct({ id: schema.variants.apolloSequenceId }).from(schema.variants).where(isNotNull(schema.variants.apolloSequenceId));
  const ids = seqs.map((s) => s.id!).filter(Boolean);
  if (!ids.length) return { processed: 0, newEvents: 0 };

  let processed = 0, newEvents = 0;
  for (let page = 1; page <= maxPages; page++) {
    const { messages, totalPages } = await apollo.searchEmailerMessages(ids, page);
    for (const m of messages) {
      processed++;
      if (!m.contact_id) continue;
      const contact = await findContactByApolloId(m.contact_id);
      if (!contact) continue;
      const enrollmentId = await findEnrollment(contact.id, m.emailer_campaign_id);
      const base = { contactId: contact.id, source: "apollo", enrollmentId, payload: { subject: m.subject, status: m.status, apollo_message_id: m.id } };
      const when = (s?: string | null) => (s ? new Date(s) : undefined);

      const items: [boolean, Parameters<typeof recordEvent>[0]["type"], string | null | undefined][] = [
        [m.status === "completed" || !!m.completed_at, "sent", m.completed_at],
        [(m.num_opens ?? 0) > 0 || !!m.opened_at, "opened", m.opened_at],
        [(m.num_clicks ?? 0) > 0 || !!m.clicked_at, "clicked", m.clicked_at],
        [!!m.replied || !!m.replied_at, "replied", m.replied_at],
        [!!m.bounce || m.status === "bounced", "bounced", m.completed_at],
      ];
      for (const [hit, type, at] of items) {
        if (!hit) continue;
        const ev = await recordEvent({ ...base, type, externalId: `${m.id}:${type}`, occurredAt: when(at) });
        if (ev) {
          newEvents++;
          if (type === "replied") {
            await notifySlack("acquisitie", `:incoming_envelope: Reply binnen van ${contact.firstName ?? ""} ${contact.lastName ?? ""} – nog beoordelen`, { Onderwerp: m.subject }, crmUrl(`/contacts/${contact.id}`));
          }
        }
      }
    }
    if (page >= totalPages) break;
  }
  return { processed, newEvents };
}
