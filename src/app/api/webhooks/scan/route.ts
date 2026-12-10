import { z } from "zod";
import { handleScanResult } from "@/lib/services/scan";
import { safeEqual } from "@/lib/secrets";

const Finding = z.object({ severity: z.string().optional(), title: z.string().optional(), name: z.string().optional() }).passthrough();
const Body = z.object({
  id: z.string().optional(), ref: z.string().optional(), email: z.string().email().optional(), name: z.string().optional(),
  domain: z.string().optional(), url: z.string().optional(),
  score: z.union([z.number(), z.string()]).optional(), grade: z.string().optional(), summary: z.string().optional(),
  reportUrl: z.string().optional(), report_url: z.string().optional(),
  findings: z.array(Finding).optional(),
}).passthrough();

/**
 * Zelfscan (MCP) → CRM. Header: x-webhook-secret: $WEBHOOK_SECRET (of ?secret=).
 * Minimaal één van: ref (uit de persoonlijke scan-link), email, domain of url.
 */
export async function POST(req: Request) {
  const secret = req.headers.get("x-webhook-secret") ?? new URL(req.url).searchParams.get("secret");
  if (!safeEqual(secret, process.env.WEBHOOK_SECRET)) return new Response("unauthorized", { status: 401 });
  const raw = await req.json().catch(() => null);
  const p = Body.safeParse(raw);
  if (!p.success) return Response.json({ error: p.error.issues }, { status: 400 });
  const b = p.data;
  if (!b.ref && !b.email && !b.domain && !b.url) return Response.json({ error: "ref, email, domain of url is verplicht" }, { status: 400 });
  const res = await handleScanResult({
    id: b.id, ref: b.ref, email: b.email, name: b.name, domain: b.domain, url: b.url, score: b.score, grade: b.grade, summary: b.summary,
    reportUrl: b.reportUrl ?? b.report_url,
    findings: b.findings?.map((f) => ({ severity: f.severity, title: f.title ?? f.name ?? "onbekende bevinding" })),
    raw: raw as Record<string, unknown>,
  });
  return Response.json({ ok: true, ...res });
}
