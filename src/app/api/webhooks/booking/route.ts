import { handleMeetingBooked } from "@/lib/services/events";
import { safeEqual } from "@/lib/secrets";

/**
 * Vibe check geboekt. Werkt met Cal.com (BOOKING_CREATED) en met een simpele eigen payload:
 * { "email": "...", "startTime": "...", "id": "..." }.  Header: x-webhook-secret: $WEBHOOK_SECRET
 */
export async function POST(req: Request) {
  if (!safeEqual(req.headers.get("x-webhook-secret") ?? new URL(req.url).searchParams.get("secret"), process.env.WEBHOOK_SECRET)) {
    return new Response("unauthorized", { status: 401 });
  }
  type Booking = { email?: string; attendees?: { email?: string }[]; startTime?: string; uid?: string; id?: string | number; title?: string };
  const body = await req.json().catch(() => null) as (Booking & { payload?: Booking }) | null;
  if (!body) return new Response("bad json", { status: 400 });
  const p: Booking = body.payload ?? body; // Cal.com nest in payload
  const email = p.email ?? p.attendees?.[0]?.email;
  if (!email) return Response.json({ error: "email ontbreekt" }, { status: 400 });
  await handleMeetingBooked({ email, startsAt: p.startTime, source: "booking", externalId: String(p.uid ?? p.id ?? `${email}:${p.startTime}`), payload: { title: p.title } });
  return Response.json({ ok: true });
}
