import { z } from "zod";
import { handleWebsiteRequest } from "@/lib/services/inbound";
import { safeEqual } from "@/lib/secrets";

const s = (n: number) => z.string().max(n).nullish();
const Attribution = z.object({
  gclid: s(300), gbraid: s(300), wbraid: s(300),
  utmSource: s(120), utmMedium: s(120), utmCampaign: s(120), utmContent: s(120), utmTerm: s(120),
  landingPage: s(120), clickedAt: s(40), adConsent: z.boolean().default(false),
});
const Body = z.object({
  leadId: z.string().min(1).max(64), kind: z.enum(["call", "prescan"]), at: z.string().optional(),
  name: z.string().min(1).max(120), email: z.string().email().max(200),
  role: s(120), message: s(2000), domain: s(300), domainMatch: z.boolean().nullish(),
  consentAt: s(40), consentIp: s(64), consentVersion: s(20),
  built: s(500), data: s(300), stage: s(40), risk: s(10), ref: s(32),
  // Kapotte herkomstgegevens mogen nooit een lead kosten.
  attribution: Attribution.nullish().catch(null),
});

/**
 * blablabuild.com/vibe-check → CRM. Header: x-webhook-secret: $WEBSITE_WEBHOOK_SECRET (of $WEBHOOK_SECRET).
 * Een pre-scan zonder toestemming (consentAt) of domein wordt geweigerd: zonder toestemming geen scan.
 */
export async function POST(req: Request) {
  const secret = req.headers.get("x-webhook-secret");
  if (!safeEqual(secret, process.env.WEBSITE_WEBHOOK_SECRET) && !safeEqual(secret, process.env.WEBHOOK_SECRET)) return new Response("unauthorized", { status: 401 });
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  const b = p.data;
  if (b.kind === "prescan" && (!b.domain || !b.consentAt)) return Response.json({ error: "pre-scan zonder domein of toestemming" }, { status: 400 });
  const res = await handleWebsiteRequest({
    leadId: b.leadId, kind: b.kind, at: b.at, name: b.name, email: b.email, role: b.role, message: b.message, domain: b.domain,
    domainMatch: b.domainMatch ?? null, consentAt: b.consentAt, consentIp: b.consentIp, consentVersion: b.consentVersion,
    built: b.built, data: b.data, stage: b.stage, risk: b.risk, ref: b.ref, attribution: b.attribution ?? null,
  });
  return Response.json({ ok: true, ...res });
}
