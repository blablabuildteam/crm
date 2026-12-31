import { safeUrl } from "@/lib/domain";
import { asc, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Attribution, VibeCheck, WebsiteRequest } from "@/db/schema";
import { Card, Table, A, Button, Field, Pill, PageHeader, Stat } from "@/components/ui";
import { securitycheckReady, SECURITYCHECK_URL } from "@/lib/services/vibecheck";
import { attributionLabel, fromGoogleAds } from "@/lib/attribution";
import { human, isOpenRequest, scannedAfter } from "@/lib/requests";
import { freeScanPhase, toMeeting, PHASE, type FreeScanPhase, type Meeting } from "@/lib/freescan";
import { FreeScanActions } from "@/components/free-scan-actions";
import { newVibeCheckAction } from "../actions";

export const dynamic = "force-dynamic";
/** Acties op deze pagina roepen Claude, Apollo of Securitycheck aan: ruim de tijd geven. */
export const maxDuration = 120;

const fmt = (iso?: string | Date | null) => (iso ? new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short" }) : "–");
const SEV: [string, string, "bad" | "warn" | "neutral"][] = [["critical", "kritiek", "bad"], ["high", "hoog", "bad"], ["medium", "middel", "warn"], ["low", "laag", "neutral"]];

const PHASES: FreeScanPhase[] = ["start", "running", "discuss", "planned", "decide", "proposal", "won"];
const sevPills = (v: VibeCheck) => SEV.filter(([k]) => v.counts?.[k as keyof typeof v.counts]).map(([k, l, t]) => <Pill key={k} tone={t}>{v.counts[k as keyof typeof v.counts]} {l}</Pill>);

/** Alles rond de Vibe Check op één plek: aanvragen via de website, lopende scans, rapporten en een nieuwe scan starten. */
export default async function VibeChecks({ searchParams }: PageProps<"/vibe-checks">) {
  const sp = await searchParams;
  const c = schema.companies;
  const rows = await db().select().from(c)
    .where(or(isNotNull(c.websiteRequest), isNotNull(c.vibeCheckRun), isNotNull(c.vibeCheck), isNotNull(c.scan)))
    .orderBy(desc(sql`coalesce(${c.vibeCheckAt}, ${c.updatedAt})`)).limit(300);
  const ready = securitycheckReady();
  const calls = rows.filter((r) => r.websiteRequest?.kind === "call" && isOpenRequest(r));
  const [meetings, history] = await Promise.all([
    db().select({ companyId: schema.events.companyId, occurredAt: schema.events.occurredAt, payload: schema.events.payload }).from(schema.events).where(eq(schema.events.type, "meeting_booked")),
    db().select({ companyId: schema.events.companyId, payload: schema.events.payload }).from(schema.events).where(eq(schema.events.type, "website_request")).orderBy(asc(schema.events.occurredAt)),
  ]);
  // De advertentieklik telt voor het hele bedrijf, ook als een collega later rechtstreeks iets aanvraagt.
  const adClick = new Map<string, Attribution>();
  for (const h of history) {
    const a = (h.payload as WebsiteRequest | null)?.attribution;
    if (h.companyId && a && fromGoogleAds(a) && !adClick.has(h.companyId)) adClick.set(h.companyId, a);
  }
  const met = new Set(meetings.map((m) => m.companyId));
  const byCompany = new Map<string, Meeting[]>();
  for (const m of meetings) if (m.companyId) byCompany.set(m.companyId, [...(byCompany.get(m.companyId) ?? []), toMeeting(m)]);
  const free = rows.flatMap((r) => { const phase = freeScanPhase(r, byCompany.get(r.id) ?? []); return phase ? [{ r, phase }] : []; });
  const count = (k: FreeScanPhase) => free.filter((x) => x.phase === k).length;
  // Wat het verst is, staat bovenaan: daar zit de opdracht. Klaar en afgevallen onderaan.
  const open = free.filter((x) => !["won", "closed"].includes(x.phase)).sort((a, b) => PHASES.indexOf(b.phase) - PHASES.indexOf(a.phase));
  const closed = free.filter((x) => ["won", "closed"].includes(x.phase));
  // Per bron: hoeveel aanvragen worden een gesprek, een voorstel en een opdracht?
  const sources = new Map<string, { requests: number; talked: number; proposal: number; won: number; value: number }>();
  for (const r of rows) {
    const w = r.websiteRequest;
    if (!w) continue;
    const a = adClick.get(r.id) ?? w.attribution;
    const key = a ? [fromGoogleAds(a) ? "Google Ads" : a.utmSource, a.utmCampaign].filter(Boolean).join(" · ") || "Onbekend" : w.ref ? "Eigen outreach" : "Rechtstreeks";
    const s = sources.get(key) ?? { requests: 0, talked: 0, proposal: 0, won: 0, value: 0 };
    s.requests++;
    if (met.has(r.id) || ["vibe_check", "proposal", "won"].includes(r.stage)) s.talked++;
    if (["proposal", "won"].includes(r.stage)) s.proposal++;
    if (r.stage === "won") { s.won++; s.value += r.dealValue ?? 0; }
    sources.set(key, s);
  }
  const running = rows.filter((r) => r.vibeCheckRun);
  const reports = rows.filter((r) => r.vibeCheck).sort((a, b) => (b.vibeCheckAt?.getTime() ?? 0) - (a.vibeCheckAt?.getTime() ?? 0));
  const selfScans = rows.filter((r) => r.scan);

  return (
    <>
      <PageHeader eyebrow="Security" title="Vibe Checks" sub="Aanvragen via de website, lopende scans en rapporten. Scannen kan alleen met toestemming: een getekende opdracht, of een pre-scan-aanvraag met toestemming via de website." />
      {typeof sp.vcfout === "string" && <p className="rounded-xl bg-red-400/10 px-4 py-3 text-sm text-red-300">{sp.vcfout}</p>}
      {sp.vc === "gestart" && <p className="rounded-xl bg-emerald-400/10 px-4 py-3 text-sm text-emerald-300">Scan gestart. Het rapport verschijnt hier vanzelf, meestal binnen 20–40 minuten.</p>}
      {!ready && <p className="rounded-xl border border-line px-4 py-3 text-sm text-muted">De koppeling met Securitycheck staat nog niet aan (SECURITYCHECK_SECRET). Starten kan dan alleen in <a href={safeUrl(SECURITYCHECK_URL) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-violet-300 hover:underline">Securitycheck zelf ↗</a>.</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Gratis scans open" value={open.length} sub={`${count("start")} nog te starten`} />
        <Stat label="Lopende scans" value={running.length} sub="rapport komt vanzelf binnen" />
        <Stat label="Rapporten" value={reports.length} sub={reports.length ? `laatste ${fmt(reports[0].vibeCheckAt)}` : "nog geen"} />
        <Stat label="Zelfscans" value={selfScans.length} sub="door de prospect zelf gedaan" />
      </div>

      <Card title="Gratis scans" right={<span className="text-xs text-faint">van aanvraag tot opdracht</span>}>
        {!free.length ? <p className="text-sm text-muted">Nog geen gratis scans. Zodra iemand er een aanvraagt op de website, staat die hier, met een taak in Vandaag.</p> : <>
          <div className="mb-4 flex flex-wrap gap-2 text-xs">
            {PHASES.map((k) => <span key={k} className="flex items-center gap-1.5"><Pill tone={count(k) ? PHASE[k].tone : "neutral"}>{PHASE[k].label}</Pill><span className="mr-3 tabular-nums text-muted">{count(k)}</span></span>)}
          </div>
          <Table head={["Aanvraag", "Domein", "Uitslag", "Stand", "Volgende stap"]} rows={[...open, ...closed.slice(0, 10)].map(({ r, phase }) => {
            const w = r.websiteRequest!;
            const v = r.vibeCheck && scannedAfter(r, w) ? r.vibeCheck : null;
            return [
              <span key="w"><A href={`/companies/${r.id}`}>{w.name}</A><span className="block text-xs text-faint">{fmt(w.at)} · {attributionLabel(w.attribution) ?? "rechtstreeks"}</span></span>,
              <span key="d">{w.domain}<span className="block text-xs text-faint">{human(w.built) ?? "tool onbekend"}{!w.domainMatch && " · eigenaarschap checken"}</span></span>,
              v ? <span key="u" className="flex flex-wrap items-center gap-1"><span className="mr-1 text-lg font-semibold">{v.grade ?? "–"}</span>{sevPills(v)}</span> : "–",
              <Pill key="s" tone={PHASE[phase].tone}>{PHASE[phase].label}</Pill>,
              <FreeScanActions key="a" co={r} phase={phase} back="/vibe-checks" />,
            ];
          })} /></>}
      </Card>

      {calls.length > 0 && <Card title="Gesprekken aangevraagd">
        <Table head={["Wanneer", "Wie", "Domein", "Herkomst", ""]} rows={calls.map((r) => {
          const w = r.websiteRequest!;
          return [fmt(w.at), <span key="w"><A href={`/companies/${r.id}`}>{w.name}</A><span className="block text-xs text-faint">{w.email}{w.role ? ` · ${w.role}` : ""}</span></span>,
            w.domain ?? "–", <span key="h" className="text-xs text-muted">{attributionLabel(w.attribution) ?? "–"}</span>, <A key="a" href={`/companies/${r.id}`}>Openen →</A>];
        })} />
      </Card>}

      {sources.size > 0 && <Card title="Wat levert elke bron op?" right={<span className="text-xs text-faint">stuur op gesprekken en opdrachten, niet op aanvragen</span>}>
        <Table head={["Bron", "Aanvragen", "Gesprek", "Voorstel", "Gewonnen", "Waarde"]} rows={[...sources].sort((a, b) => b[1].requests - a[1].requests).map(([k, s]) =>
          [k, s.requests, s.talked, s.proposal, s.won, s.value ? `€ ${s.value.toLocaleString("nl-NL")}` : "–"])} />
      </Card>}

      {running.length > 0 && <Card title="Lopende scans">
        <Table head={["Bedrijf", "Domein", "Niveau", "Gestart", "Door", ""]} rows={running.map((r) => [<A key="a" href={`/companies/${r.id}`}>{r.name}</A>, r.vibeCheckRun!.domain, r.vibeCheckRun!.level,
          fmt(r.vibeCheckRun!.startedAt), r.vibeCheckRun!.startedBy, r.vibeCheckRun!.scanUrl ? <a key="l" href={safeUrl(r.vibeCheckRun!.scanUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-xs text-violet-300 hover:underline">Live ↗</a> : ""])} />
      </Card>}

      <Card title="Rapporten">
        {!reports.length ? <p className="text-sm text-muted">Nog geen rapporten. Na elke scan komt het cijfer en de kopregel hier binnen; de vondsten zelf staan achter de link in Securitycheck.</p> :
          <Table head={["Bedrijf", "Cijfer", "Bevindingen", "Kern", "Datum", ""]} rows={reports.map((r) => {
            const v = r.vibeCheck!;
            return [<span key="a"><A href={`/companies/${r.id}`}>{r.name}</A><span className="block text-xs text-faint">{v.kind === "prescan" ? "gratis scan" : "Vibe Check"}</span></span>, <span key="g" className="text-lg font-semibold">{v.grade ?? "–"}</span>,
              <span key="c" className="flex flex-wrap gap-1">{sevPills(v)}</span>,
              <span key="h" className="text-xs text-muted">{v.headline ?? "–"}</span>, fmt(r.vibeCheckAt),
              v.reportUrl ? <a key="l" href={safeUrl(v.reportUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-xs text-violet-300 hover:underline">Rapport ↗</a> : ""];
          })} />}
      </Card>

      <Card title="Nieuwe Vibe Check (klant heeft getekend)">
        {!ready ? <p className="text-sm text-muted">Kan zodra de koppeling met Securitycheck aan staat.</p> : (
          <form action={newVibeCheckAction} className="grid gap-3 md:grid-cols-2">
            <Field label="Bedrijfsnaam" name="name" placeholder="Acme" />
            <Field label="Domein van de app" name="domain" placeholder="acme.nl" />
            <Field label="Contactpersoon (optioneel)" name="person" placeholder="Sanne de Vries" />
            <Field label="E-mail contactpersoon (optioneel)" name="email" placeholder="sanne@acme.nl" />
            <Field label="Opdracht getekend op" name="agreementDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
            <Field label="Kenmerk (optioneel)" name="agreementRef" placeholder="offerte 2026-041" />
            <div className="space-y-1 text-xs md:col-span-2">
              <label className="flex items-center gap-2"><input type="radio" name="level" value="1" defaultChecked /> Niveau 1 · passief: wat een browser ook ophaalt</label>
              <label className="flex items-center gap-2"><input type="radio" name="level" value="2" /> Niveau 2 · actief: paden raden, eigen requests</label>
              <label className="ml-5 flex items-center gap-2 text-faint"><input type="checkbox" name="confirmActive" /> De klant tekende expliciet voor actief testen</label>
              <label className="flex items-start gap-2 pt-1"><input type="checkbox" name="confirm" className="mt-0.5" /> <span>De klant heeft de opdracht getekend en toestemming gegeven om dit domein en de subdomeinen te scannen. Dit gaat als toestemmingsbewijs mee naar Securitycheck.</span></label>
            </div>
            <div><Button>Scan starten</Button></div>
          </form>)}
      </Card>
    </>
  );
}
