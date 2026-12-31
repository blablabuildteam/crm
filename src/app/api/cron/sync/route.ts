import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { syncApollo } from "@/lib/services/sync";
import { enrollNextBatch } from "@/lib/services/enroll";
import { cronAuthorized } from "@/lib/auth";
import { runGuardrails, weeklyLearningIfDue } from "@/lib/services/learn";

export const maxDuration = 300;

/** Draait via Vercel Cron (zie vercel.json). Vercel stuurt Authorization: Bearer $CRON_SECRET mee. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) {
    return new Response("unauthorized", { status: 401 });
  }
  const url = new URL(req.url);
  const result: Record<string, unknown> = {};
  result.sync = await syncApollo().catch((e) => ({ error: String(e) }));
  // Eerst de vangrails (pauzeert te veel bounces/afmeldingen), dan pas nieuwe mensen inschrijven.
  result.guardrails = await runGuardrails().catch((e) => ({ error: String(e) }));
  result.learning = await weeklyLearningIfDue().catch((e) => ({ error: String(e) }));
  if (url.searchParams.get("enroll") !== "0") {
    const active = await db().select({ id: schema.campaigns.id }).from(schema.campaigns).where(eq(schema.campaigns.status, "active"));
    // Na elkaar, niet tegelijk: zo kan één persoon nooit in twee campagnes tegelijk belanden.
    const enroll: unknown[] = [];
    for (const c of active) enroll.push(await enrollNextBatch(c.id).catch((e) => ({ error: String(e) })));
    result.enroll = enroll;
  }
  return Response.json(result);
}
