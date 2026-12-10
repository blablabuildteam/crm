import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { VibeCheck } from "@/db/schema";
import { notifySlack, crmUrl } from "@/lib/slack";
import { addBusinessDays } from "@/lib/schedule";
import { addFollowupTask } from "./tasks";

const { companies, events } = schema;

export type VibeCheckInput = {
  runId: string; domain: string; level?: number; status?: string; grade?: string | null; headline?: string | null;
  counts?: VibeCheck["counts"]; reportUrl?: string | null; finishedAt?: string;
};

export const SECURITYCHECK_URL = process.env.SECURITYCHECK_URL ?? "https://securitycheck-one.vercel.app";
const host = (s: string) => s.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].toLowerCase();

/**
 * Securitycheck → CRM: een betaalde Vibe Check is klaar. Koppelt het rapport aan het bedrijf (op domein),
 * zet de vervolgstappen uit het proces klaar (gesprek van een uur, hertest binnen 3 maanden) en meldt het in #vibe-check.
 * Idempotent op runId: een tweede melding van dezelfde scan maakt geen dubbele taken.
 */
export async function handleVibeCheckReport(input: VibeCheckInput) {
  const d = db();
  const domain = host(input.domain);
  let [company] = await d.select().from(companies).where(sql`lower(regexp_replace(${companies.domain}, '^www\\.', '')) = ${domain}`).limit(1);
  if (!company) [company] = await d.insert(companies).values({ name: domain, domain, labels: ["bron:vibecheck"], stage: "vibe_check" }).returning();

  const vc: VibeCheck = {
    runId: input.runId, level: input.level ?? null, grade: input.grade ?? null, headline: input.headline ?? null,
    counts: input.counts ?? {}, reportUrl: input.reportUrl ?? `${SECURITYCHECK_URL}/scans/${input.runId}`,
    finishedAt: input.finishedAt ?? new Date().toISOString(),
  };
  const [ev] = await d.insert(events).values({ companyId: company.id, type: "vibe_check_report", source: "securitycheck", externalId: input.runId, payload: { ...vc, status: input.status } })
    .onConflictDoNothing().returning({ id: events.id });
  await d.update(companies).set({ vibeCheck: vc, vibeCheckAt: new Date(vc.finishedAt), updatedAt: sql`now()` }).where(eq(companies.id, company.id));
  if (!ev) return { companyId: company.id, duplicate: true };

  const c = vc.counts;
  const summary = [c.critical && `${c.critical} kritiek`, c.high && `${c.high} hoog`, c.medium && `${c.medium} middel`, c.low && `${c.low} laag`].filter(Boolean).join(", ") || "geen vondsten";
  await addFollowupTask({
    companyId: company.id, dueAt: addBusinessDays(new Date(), 1),
    title: `Vibe Check-rapport bespreken met ${company.name} (gesprek van een uur)`,
    body: `${vc.headline ?? ""}\nCijfer ${vc.grade ?? "–"} · ${summary}\nLees het rapport eerst zelf na: ${vc.reportUrl}`.trim(),
  });
  await addFollowupTask({
    companyId: company.id, dueAt: addBusinessDays(new Date(), 50),
    title: `Hertest inplannen voor ${company.name} (zit in de Vibe Check, binnen 3 maanden)`,
    body: `Vraag of de fixes erin zitten en plan de hertest. Vorige scan: ${vc.reportUrl}`,
  });
  await notifySlack("vibecheck", `📄 Vibe Check-rapport klaar: ${company.name}`, {
    Cijfer: vc.grade, Vondsten: summary, Kop: vc.headline, Niveau: vc.level ? `niveau ${vc.level}` : null,
  }, crmUrl(`/companies/${company.id}`));
  return { companyId: company.id, duplicate: false };
}
