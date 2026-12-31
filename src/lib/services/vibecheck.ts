import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { VibeCheck, VibeCheckRun } from "@/db/schema";
import { notifySlack, crmUrl } from "@/lib/slack";
import { addBusinessDays } from "@/lib/schedule";
import { addFollowupTask } from "./tasks";
import { closeFreeScanTasks, planResultFollowup } from "./freescan";
import { emailMatchesDomain } from "@/lib/domain";

const { companies, events } = schema;

export type VibeCheckInput = {
  runId: string; domain: string; level?: number; status?: string; grade?: string | null; headline?: string | null;
  counts?: VibeCheck["counts"]; reportUrl?: string | null; finishedAt?: string;
};

export const SECURITYCHECK_URL = (process.env.SECURITYCHECK_URL ?? "https://securitycheck-one.vercel.app").replace(/\/$/, "");
/** Eén gedeeld geheim voor beide richtingen (CRM → Securitycheck en terug). Zelfde waarde in beide Vercel-projecten. */
export const securitycheckReady = () => !!process.env.SECURITYCHECK_SECRET;
const PRESCAN_REF = "pre-scan via website";
/** Fases waarin scannen mag: er is getekend. */
export const SIGNED_STAGES = ["vibe_check", "proposal", "won"];
/** Na een dag zonder melding van Securitycheck is een scan vrijwel zeker blijven hangen: dan mag je opnieuw starten. */
export const RUN_STALE_HOURS = 24;
export const runIsStale = (run: VibeCheckRun | null | undefined, now = Date.now()) => !!run && now - new Date(run.startedAt).getTime() > RUN_STALE_HOURS * 3600_000;
/** Toestemming uit het websiteformulier is 30 dagen geldig. */
const CONSENT_DAYS = 30;
const host = (s: string) => s.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].toLowerCase();

/**
 * Securitycheck → CRM: een scan is klaar. Koppelt het rapport aan het bedrijf (op domein) en meldt het in #vibe-check.
 * Betaalde Vibe Check: gesprek van een uur en hertest binnen 3 maanden. Gratis scan: uitslag bespreken en opvolgen.
 * Idempotent op runId: een tweede melding van dezelfde scan maakt geen dubbele taken.
 */
export async function handleVibeCheckReport(input: VibeCheckInput & { crmCompanyId?: string; error?: string }) {
  const d = db();
  const domain = host(input.domain);
  let [company] = input.crmCompanyId && /^[0-9a-f-]{36}$/i.test(input.crmCompanyId) ? await d.select().from(companies).where(eq(companies.id, input.crmCompanyId)) : [];
  // Dan het bedrijf waar deze scan voor gestart is (de app kan op een subdomein draaien: app.acme.nl ↔ acme.nl).
  if (!company) [company] = await d.select().from(companies).where(sql`${companies.vibeCheckRun}->>'runId' = ${input.runId}`).limit(1);
  if (!company) {
    const [started] = await d.select({ companyId: events.companyId }).from(events).where(and(eq(events.source, "crm"), eq(events.externalId, `${input.runId}:started`))).limit(1);
    if (started?.companyId) [company] = await d.select().from(companies).where(eq(companies.id, started.companyId));
  }
  if (!company) [company] = await d.select().from(companies).where(sql`lower(regexp_replace(${companies.domain}, '^www\\.', '')) = ${domain}`).limit(1);
  if (!company) [company] = await d.insert(companies).values({ name: domain, domain, labels: ["bron:vibecheck"], stage: "vibe_check" }).returning();

  // Of dit de gratis scan was, staat in het startmoment; de melding zelf zegt dat niet.
  const [started] = await d.select({ payload: events.payload }).from(events)
    .where(and(eq(events.source, "crm"), eq(events.externalId, `${input.runId}:started`))).limit(1);
  const run = started?.payload as VibeCheckRun | undefined;
  const prescan = run?.kind === "prescan" || run?.agreementRef === PRESCAN_REF;
  const label = prescan ? "Gratis scan" : "Vibe Check-scan";

  if (input.status === "failed") {
    const [ev] = await d.insert(events).values({ companyId: company.id, type: "note", source: "securitycheck", externalId: `${input.runId}:failed`, payload: { runId: input.runId, error: input.error ?? null } })
      .onConflictDoNothing().returning({ id: events.id });
    if (company.vibeCheckRun?.runId === input.runId) await d.update(companies).set({ vibeCheckRun: null }).where(eq(companies.id, company.id));
    if (ev) {
      await addFollowupTask({ companyId: company.id, title: prescan ? `Gratis scan: mislukt voor ${company.name}, start opnieuw` : `Vibe Check-scan mislukt voor ${company.name}: kijk in Securitycheck`, body: `${input.error ?? "Geen foutmelding meegegeven."}\n${SECURITYCHECK_URL}/scans/${input.runId}` });
      await notifySlack("vibecheck", `⚠️ ${label} mislukt: ${company.name}`, { Fout: input.error ?? null }, crmUrl(`/companies/${company.id}`));
    }
    return { companyId: company.id, duplicate: !ev };
  }

  const vc: VibeCheck = {
    kind: prescan ? "prescan" : "full",
    runId: input.runId, level: input.level ?? null, grade: input.grade ?? null, headline: input.headline ?? null,
    counts: input.counts ?? {}, reportUrl: input.reportUrl ?? `${SECURITYCHECK_URL}/scans/${input.runId}`,
    finishedAt: input.finishedAt ?? new Date().toISOString(),
  };
  if (Number.isNaN(new Date(vc.finishedAt).getTime()) || new Date(vc.finishedAt).getTime() > Date.now() + 5 * 60_000) vc.finishedAt = new Date().toISOString();
  const [ev] = await d.insert(events).values({ companyId: company.id, type: "vibe_check_report", source: "securitycheck", externalId: input.runId, payload: { ...vc, status: input.status } })
    .onConflictDoNothing().returning({ id: events.id });
  // Een oude melding die later (opnieuw) binnenkomt, overschrijft nooit een nieuwer rapport.
  const newer = company.vibeCheckAt && company.vibeCheck?.runId !== vc.runId && company.vibeCheckAt.getTime() > new Date(vc.finishedAt).getTime();
  await d.update(companies).set({
    ...(newer ? {} : { vibeCheck: vc, vibeCheckAt: new Date(vc.finishedAt) }), updatedAt: sql`now()`,
    ...(company.vibeCheckRun?.runId === input.runId ? { vibeCheckRun: null } : {}),
  }).where(eq(companies.id, company.id));
  if (!ev) return { companyId: company.id, duplicate: true };

  const c = vc.counts;
  const summary = [c.critical && `${c.critical} kritiek`, c.high && `${c.high} hoog`, c.medium && `${c.medium} middel`, c.low && `${c.low} laag`].filter(Boolean).join(", ") || "geen vondsten";
  if (prescan) {
    await planResultFollowup({ ...company, vibeCheck: vc, vibeCheckAt: new Date(vc.finishedAt), vibeCheckRun: null }, summary);
    await notifySlack("vibecheck", `📄 Uitslag gratis scan binnen: ${company.name}`, {
      Cijfer: vc.grade, Vondsten: summary, Kop: vc.headline, "Volgende stap": "Lees het rapport en plan 30 minuten",
    }, crmUrl(`/companies/${company.id}`));
    return { companyId: company.id, duplicate: false };
  }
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

/**
 * CRM → Securitycheck: start een Vibe Check-scan voor een bedrijf dat getekend heeft.
 * De toestemming (wie, wanneer, welke opdracht, welk niveau) gaat mee en komt in het scanrecord van Securitycheck.
 * Het rapport komt later terug via /api/webhooks/vibecheck (handleVibeCheckReport).
 */
export async function startVibeCheck(companyId: string, opts: { level: 1 | 2; agreementDate: string; agreementRef?: string | null; startedBy: string; prescan?: { ownershipVerified?: boolean } }) {
  const secret = process.env.SECURITYCHECK_SECRET;
  if (!secret) throw new Error("De koppeling met Securitycheck staat nog niet aan (SECURITYCHECK_SECRET ontbreekt).");
  const d = db();
  const [co] = await d.select().from(companies).where(eq(companies.id, companyId));
  if (!co) throw new Error("Bedrijf niet gevonden");
  if (co.vibeCheckRun && !runIsStale(co.vibeCheckRun)) throw new Error("Er loopt al een scan voor dit bedrijf.");
  let domain: string;
  let consentText: string;
  if (opts.prescan) {
    // Gratis pre-scan: alleen met de toestemming uit het websiteformulier, alleen niveau 1, alleen het aangevraagde domein.
    const r = co.websiteRequest;
    if (r?.kind !== "prescan" || !r.consentAt || !r.domain) throw new Error("Er is geen pre-scan-aanvraag met toestemming voor dit bedrijf.");
    const consentAt = new Date(r.consentAt).getTime();
    if (Number.isNaN(consentAt)) throw new Error("De toestemming heeft geen geldige datum: vraag de aanvrager het formulier opnieuw in te vullen.");
    if (Date.now() - consentAt > CONSENT_DAYS * 864e5) throw new Error(`De toestemming is ouder dan ${CONSENT_DAYS} dagen: vraag de aanvrager het formulier opnieuw in te vullen.`);
    // Eén toestemming, één scan. Mislukte scans tellen niet (die gaven geen rapport).
    if (r.usedRunId && !(await scanFailed(co.id, r.usedRunId))) throw new Error("Op deze toestemming is al een gratis scan gedaan. Voor een nieuwe scan moet de aanvrager opnieuw toestemming geven.");
    // De website zegt zelf of het e-mailadres bij het domein hoort; we rekenen het hier na, want dat bepaalt of we mogen scannen.
    const matches = emailMatchesDomain(r.email, r.domain);
    if (!matches && !opts.prescan.ownershipVerified) throw new Error("Het e-mailadres van de aanvrager hoort niet bij het domein: bevestig eerst dat deze persoon over de app gaat.");
    domain = host(r.domain);
    opts = { ...opts, level: 1, agreementDate: r.consentAt.slice(0, 10), agreementRef: PRESCAN_REF };
    consentText = `Gratis pre-scan aangevraagd via blablabuild.com/vibe-check door ${r.name} (${r.email}) op ${r.consentAt}`
      + `${r.consentIp ? ` vanaf IP ${r.consentIp}` : ""}, toestemmingstekst versie ${r.consentVersion ?? "onbekend"}. Toestemming voor niveau 1 (passief) op ${domain}. `
      + `Eigenaarschap: ${matches ? "e-mailadres hoort bij het domein" : `handmatig bevestigd door ${opts.startedBy}`}. Gestart door ${opts.startedBy} vanuit het CRM.`;
  } else {
    if (!SIGNED_STAGES.includes(co.stage)) throw new Error("Scannen mag pas na een getekende opdracht: zet het bedrijf eerst op fase Vibe check.");
    if (!co.domain) throw new Error("Dit bedrijf heeft geen domein.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.agreementDate) || new Date(opts.agreementDate) > new Date()) throw new Error("Vul de datum in waarop de opdracht getekend is (niet in de toekomst).");
    domain = host(co.domain);
    consentText = `Opdracht voor de Vibe Check getekend op ${opts.agreementDate}${opts.agreementRef ? ` (${opts.agreementRef})` : ""}. `
      + `De klant gaf toestemming voor niveau ${opts.level} (${opts.level === 2 ? "actief" : "passief"}) op ${domain}. Gestart door ${opts.startedBy} vanuit het CRM.`;
  }
  const res = await fetch(`${SECURITYCHECK_URL}/api/crm/scans`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify({
      // Securitycheck stuurt de melding altijd naar zijn eigen CRM_WEBHOOK_URL (geen callbackUrl) en neemt als
      // toestemmingstijdstip het moment van binnenkomst; tekendatum, offerte en starter staan dus in consent.text.
      domain, level: opts.level, crmCompanyId: co.id,
      consent: { text: consentText.slice(0, 2000), agreementDate: opts.agreementDate },
    }),
    cache: "no-store",
  }).catch((e) => { throw new Error(`Securitycheck niet bereikbaar: ${e instanceof Error ? e.message : e}`); });
  const body = await res.json().catch(() => ({})) as { runId?: string; scanUrl?: string; error?: string };
  if (res.status === 401 || res.status === 403) throw new Error("Securitycheck weigert de sleutel: staat SECURITYCHECK_SECRET in beide Vercel-projecten op dezelfde waarde?");
  if (!res.ok || !body.runId) throw new Error(`Securitycheck weigerde de scan (${res.status})${body.error ? `: ${body.error}` : ""}`);

  const run: VibeCheckRun = {
    kind: opts.prescan ? "prescan" : "full", runId: body.runId, domain, level: opts.level, startedAt: new Date().toISOString(), startedBy: opts.startedBy,
    agreementDate: opts.agreementDate, agreementRef: opts.agreementRef ?? null, scanUrl: body.scanUrl ?? `${SECURITYCHECK_URL}/scans/${body.runId}`,
  };
  await d.update(companies).set({
    vibeCheckRun: run, updatedAt: sql`now()`,
    ...(opts.prescan && co.websiteRequest ? { websiteRequest: { ...co.websiteRequest, usedRunId: run.runId } } : {}),
  }).where(eq(companies.id, co.id));
  await d.insert(events).values({ companyId: co.id, type: "vibe_check_started", source: "crm", externalId: `${body.runId}:started`, payload: { ...run, consent: consentText } }).onConflictDoNothing();
  if (opts.prescan) await closeFreeScanTasks(co.id);
  return run;
}

async function scanFailed(companyId: string, runId: string) {
  const [f] = await db().select({ id: events.id }).from(events).where(and(eq(events.companyId, companyId), eq(events.externalId, `${runId}:failed`))).limit(1);
  return !!f;
}

/** Scan blijft hangen (geen melding van Securitycheck): handmatig vrijgeven, zodat je opnieuw kunt starten. */
export async function clearVibeCheckRun(companyId: string, by: string) {
  const d = db();
  const [co] = await d.select().from(companies).where(eq(companies.id, companyId));
  if (!co?.vibeCheckRun) return;
  await d.update(companies).set({ vibeCheckRun: null, updatedAt: sql`now()` }).where(eq(companies.id, companyId));
  await d.insert(events).values({ companyId, type: "note", source: "manual", payload: { note: `Lopende scan ${co.vibeCheckRun.runId} vrijgegeven (geen uitslag ontvangen)`, by } });
}
