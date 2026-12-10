import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { handleReply, findEnrollment } from "@/lib/services/events";
import { safeEqual } from "@/lib/secrets";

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
  if (!safeEqual(req.headers.get("x-webhook-secret"), process.env.WEBHOOK_SECRET)) return new Response("unauthorized", { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues }, { status: 400 });
  const { email, text, subject, id } = parsed.data;
  const [c] = await db().select().from(schema.contacts).where(eq(schema.contacts.email, email.toLowerCase())).limit(1);
  if (!c) return Response.json({ ok: true, matched: false });
  const cls = await handleReply({ contactId: c.id, text, subject, source: "webhook", externalId: id, enrollmentId: await findEnrollment(c.id) });
  return Response.json({ ok: true, matched: true, classification: cls });
}
