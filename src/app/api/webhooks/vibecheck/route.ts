import { z } from "zod";
import { handleVibeCheckReport } from "@/lib/services/vibecheck";
import { safeEqual } from "@/lib/secrets";

const Count = z.number().int().nonnegative().optional();
const Body = z.object({
  runId: z.string().min(1), domain: z.string().min(3), level: z.number().int().optional(), status: z.string().optional(),
  grade: z.string().nullish(), headline: z.string().nullish(), reportUrl: z.string().url().nullish(), finishedAt: z.string().optional(),
  crmCompanyId: z.string().optional(), error: z.string().optional(),
  counts: z.object({ critical: Count, high: Count, medium: Count, low: Count, info: Count }).partial().optional(),
});

/**
 * Securitycheck (betaalde Vibe Check) → CRM, na het opslaan van een scan.
 * Header: x-webhook-secret: $SECURITYCHECK_SECRET (of $WEBHOOK_SECRET). status "failed" + error bij een mislukte scan. Zie docs/securitycheck-koppeling.md.
 * Bewust zonder vondsten-details: die blijven in Securitycheck (bewijsspoor, AVG).
 */
export async function POST(req: Request) {
  const secret = req.headers.get("x-webhook-secret");
  if (!safeEqual(secret, process.env.SECURITYCHECK_SECRET) && !safeEqual(secret, process.env.WEBHOOK_SECRET)) return new Response("unauthorized", { status: 401 });
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return Response.json({ error: p.error.issues }, { status: 400 });
  return Response.json({ ok: true, ...(await handleVibeCheckReport(p.data)) });
}
