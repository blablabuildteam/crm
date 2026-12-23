import { desc, isNotNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Table, A, Button, Field, Pill, PageHeader, Stat } from "@/components/ui";
import { securitycheckReady, SECURITYCHECK_URL } from "@/lib/services/vibecheck";
import { attributionLabel } from "@/lib/attribution";
import { startPrescanAction, newVibeCheckAction } from "../actions";

export const dynamic = "force-dynamic";

const fmt = (iso?: string | Date | null) => (iso ? new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short" }) : "–");
const SEV: [string, string, "bad" | "warn" | "neutral"][] = [["critical", "kritiek", "bad"], ["high", "hoog", "bad"], ["medium", "middel", "warn"], ["low", "laag", "neutral"]];

/** Alles rond de Vibe Check op één plek: aanvragen via de website, lopende scans, rapporten en een nieuwe scan starten. */
export default async function VibeChecks({ searchParams }: PageProps<"/vibe-checks">) {
  const sp = await searchParams;
  const c = schema.companies;
  const rows = await db().select().from(c)
    .where(or(isNotNull(c.websiteRequest), isNotNull(c.vibeCheckRun), isNotNull(c.vibeCheck), isNotNull(c.scan)))
    .orderBy(desc(sql`coalesce(${c.vibeCheckAt}, ${c.updatedAt})`)).limit(300);
  const ready = securitycheckReady();
  const requests = rows.filter((r) => r.websiteRequest && !r.vibeCheckRun && !(r.vibeCheckAt && r.websiteRequest && new Date(r.vibeCheckAt) > new Date(r.websiteRequest.at)));
  const running = rows.filter((r) => r.vibeCheckRun);
  const reports = rows.filter((r) => r.vibeCheck).sort((a, b) => (b.vibeCheckAt?.getTime() ?? 0) - (a.vibeCheckAt?.getTime() ?? 0));
  const selfScans = rows.filter((r) => r.scan);

  return (
    <>
      <PageHeader eyebrow="Security" title="Vibe Checks" sub="Aanvragen via de website, lopende scans en rapporten. Scannen kan alleen met toestemming: een getekende opdracht, of een pre-scan-aanvraag met toestemming via de website." />
      {typeof sp.vcfout === "string" && <p className="rounded-xl bg-red-400/10 px-4 py-3 text-sm text-red-300">{sp.vcfout}</p>}
      {sp.vc === "gestart" && <p className="rounded-xl bg-emerald-400/10 px-4 py-3 text-sm text-emerald-300">Scan gestart. Het rapport verschijnt hier vanzelf, meestal binnen 20–40 minuten.</p>}
      {!ready && <p className="rounded-xl border border-line px-4 py-3 text-sm text-muted">De koppeling met Securitycheck staat nog niet aan (SECURITYCHECK_SECRET). Starten kan dan alleen in <a href={SECURITYCHECK_URL} target="_blank" className="text-violet-300 hover:underline">Securitycheck zelf ↗</a>.</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open aanvragen" value={requests.length} sub="via blablabuild.com/vibe-check" />
        <Stat label="Lopende scans" value={running.length} sub="rapport komt vanzelf binnen" />
        <Stat label="Rapporten" value={reports.length} sub={reports.length ? `laatste ${fmt(reports[0].vibeCheckAt)}` : "nog geen"} />
        <Stat label="Zelfscans" value={selfScans.length} sub="door de prospect zelf gedaan" />
      </div>

      <Card title="Aanvragen via de website" right={<span className="text-xs text-faint">pre-scan = gratis, niveau 1, alleen het aangevraagde domein</span>}>
        {!requests.length ? <p className="text-sm text-muted">Nog geen open aanvragen. Zodra de website ze doorstuurt, verschijnen ze hier (en in Slack), met een taak in Vandaag.</p> :
          <Table head={["Wanneer", "Wie", "Soort", "Domein", "Herkomst", "Actie"]} rows={requests.map((r) => {
            const w = r.websiteRequest!;
            return [fmt(w.at), <span key="w"><A href={`/companies/${r.id}`}>{w.name}</A><span className="block text-xs text-faint">{w.email}{w.role ? ` · ${w.role}` : ""}</span></span>,
              w.kind === "prescan" ? <Pill key="k" tone="accent">pre-scan</Pill> : <Pill key="k" tone="neutral">gesprek</Pill>,
              w.domain ? <span key="d">{w.domain} {w.kind === "prescan" && (w.domainMatch ? <Pill tone="good">e-mail hoort bij domein</Pill> : <Pill tone="warn">eigenaarschap checken</Pill>)}</span> : "–",
              <span key="h" className="text-xs text-muted">{attributionLabel(w.attribution) ?? "–"}</span>,
              w.kind === "prescan" && ready ? (
                <form key="f" action={startPrescanAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="companyId" value={r.id} /><input type="hidden" name="back" value="/vibe-checks" />
                  {!w.domainMatch && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="ownershipVerified" /> bevestigd dat diegene over de app gaat</label>}
                  <Button>Pre-scan starten</Button>
                </form>) : <A key="a" href={`/companies/${r.id}`}>Openen →</A>];
          })} />}
      </Card>

      {running.length > 0 && <Card title="Lopende scans">
        <Table head={["Bedrijf", "Domein", "Niveau", "Gestart", "Door", ""]} rows={running.map((r) => [<A key="a" href={`/companies/${r.id}`}>{r.name}</A>, r.vibeCheckRun!.domain, r.vibeCheckRun!.level,
          fmt(r.vibeCheckRun!.startedAt), r.vibeCheckRun!.startedBy, r.vibeCheckRun!.scanUrl ? <a key="l" href={r.vibeCheckRun!.scanUrl} target="_blank" className="text-xs text-violet-300 hover:underline">Live ↗</a> : ""])} />
      </Card>}

      <Card title="Rapporten">
        {!reports.length ? <p className="text-sm text-muted">Nog geen rapporten. Na elke scan komt het cijfer en de kopregel hier binnen; de vondsten zelf staan achter de link in Securitycheck.</p> :
          <Table head={["Bedrijf", "Cijfer", "Bevindingen", "Kern", "Datum", ""]} rows={reports.map((r) => {
            const v = r.vibeCheck!;
            return [<A key="a" href={`/companies/${r.id}`}>{r.name}</A>, <span key="g" className="text-lg font-semibold">{v.grade ?? "–"}</span>,
              <span key="c" className="flex flex-wrap gap-1">{SEV.filter(([k]) => v.counts?.[k as keyof typeof v.counts]).map(([k, l, t]) => <Pill key={k} tone={t}>{v.counts[k as keyof typeof v.counts]} {l}</Pill>)}</span>,
              <span key="h" className="text-xs text-muted">{v.headline ?? "–"}</span>, fmt(r.vibeCheckAt),
              v.reportUrl ? <a key="l" href={v.reportUrl} target="_blank" className="text-xs text-violet-300 hover:underline">Rapport ↗</a> : ""];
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
