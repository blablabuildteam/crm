import { createHash } from "crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { handleReply, findEnrollment } from "@/lib/services/events";
import { webhookAuthorized } from "@/lib/auth";

const Body = z.object({
  email: z.string().email(),
  text: z.string().min(1),
  subject: z.string().optional(),
  id: z.string().optional(),
});

/**
 * Generieke inbound-reply webhook (bijv. vanuit Instantly/Smartlead, een Gmail-forwarder of Zapier).
 * Header: x-webhook-secret: $WEBHOOK_SECRET
 */
export async function POST(req: Request) {
  if (!webhookAuthorized(req)) return new Response("unauthorized", { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues }, { status: 400 });
  const { email, text, subject, id } = parsed.data;
  const [c] = await db().select().from(schema.contacts).where(eq(schema.contacts.email, email.trim().toLowerCase())).limit(1);
  if (!c) return Response.json({ ok: true, matched: false });
  // Zonder id van de afzender: een vaste sleutel uit adres + tekst, zodat een herhaalde levering niet opnieuw telt.
  const externalId = id ?? `h:${createHash("sha256").update(`${email.toLowerCase()}\n${text.trim()}`).digest("hex").slice(0, 32)}`;
  const cls = await handleReply({ contactId: c.id, text, subject, source: "webhook", externalId, enrollmentId: await findEnrollment(c.id) });
  return Response.json({ ok: true, matched: true, classification: cls });
}
