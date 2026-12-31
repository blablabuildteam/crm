import { safeUrl } from "@/lib/domain";
import { isUuid } from "@/lib/ids";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Button, StageBadge, PageHeader, KV, Pill, Avatar, Field, ago, STAGE_LABEL } from "@/components/ui";
import { FORMATS } from "@/lib/playbook";
import type { Research } from "@/lib/ai";
import { saveCompanyFields, researchCompanyAction, refreshSignalsAction, saveCompanySegment, startVibeCheckAction, clearVibeCheckRunAction, setCompanyStage, completeTaskAction } from "../../actions";
import { LeadPanel } from "@/components/lead-panel";
import { toMeeting } from "@/lib/freescan";
import { eventDetail, eventLabel } from "@/lib/timeline";
import { TIER_INFO, AUTO_PREFIXES } from "@/lib/signals";
import { ROLE_LABEL } from "@/lib/roles";
import { RUN_STALE_HOURS, SECURITYCHECK_URL, SIGNED_STAGES, runIsStale, securitycheckReady } from "@/lib/services/vibecheck";

const SEV: [string, string, "bad" | "warn" | "neutral"][] = [["critical", "kritiek", "bad"], ["high", "hoog", "bad"], ["medium", "middel", "warn"], ["low", "laag", "neutral"], ["info", "info", "neutral"]];

export const dynamic = "force-dynamic";
/** Acties op deze pagina roepen Claude, Apollo of Securitycheck aan: ruim de tijd geven. */
export const maxDuration = 120;

type Enrichment = { description?: string; keywords?: string[]; tech?: string[]; founded?: number; revenue?: string; funding?: string; fundingStage?: string; lastFundingDate?: string; website?: string };

export default async function Company({ params, searchParams }: PageProps<"/companies/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const d = db();
  const [[co], people, groups] = await Promise.all([
    d.select().from(schema.companies).where(eq(schema.companies.id, id)),
    d.select().from(schema.contacts).where(eq(schema.contacts.companyId, id)),
    d.select({ g: schema.targetGroups }).from(schema.targetGroupMembers)
      .innerJoin(schema.targetGroups, eq(schema.targetGroups.id, schema.targetGroupMembers.targetGroupId)).where(eq(schema.targetGroupMembers.companyId, id)),
  ]);
  if (!co) notFound();
  const ids = people.map((p) => p.id);
  const [timeline, tasks] = await Promise.all([
    d.select().from(schema.events).where(or(eq(schema.events.companyId, id), ids.length ? inArray(schema.events.contactId, ids) : undefined)).orderBy(desc(schema.events.occurredAt)).limit(40),
    d.select().from(schema.tasks).where(and(eq(schema.tasks.status, "open"), or(eq(schema.tasks.companyId, id), ids.length ? inArray(schema.tasks.contactId, ids) : undefined))).orderBy(asc(schema.tasks.dueAt)).limit(12),
  ]);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const met = timeline.some((ev) => ev.type === "meeting_booked");
  const nameOf = (contactId: string | null) => { const p = people.find((x) => x.id === contactId); return p ? [p.firstName, p.lastName].filter(Boolean).join(" ") : null; };
  const e = (co.enrichment ?? {}) as Enrichment;
  const r = co.aiResearch as (Research & { at?: string }) | null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-5">
        <div className="vibe-ring grid h-16 w-16 place-items-center rounded-2xl bg-panel2 text-xl font-semibold">{co.name.slice(0, 2).toUpperCase()}</div>
        <div className="flex-1">
          <PageHeader eyebrow="Company" title={<span className="flex items-center gap-3">{co.name} <StageBadge stage={co.stage} /></span>}
            sub={<>{[co.industry, co.city, co.employeeCount && `${co.employeeCount} fte`].filter(Boolean).join(" · ")}{co.domain && <>{(co.industry || co.city || co.employeeCount) && " · "}<a href={safeUrl(`https://${co.domain}`) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-ink hover:underline">{co.domain} ↗</a></>}</>} />
        </div>
        <div className="flex gap-1.5">{groups.map(({ g }) => <Link key={g.id} href={`/target-groups/${g.id}`}><Pill tone="accent">{g.name}</Pill></Link>)}</div>
      </div>

      <form action={setCompanyStage} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="companyId" value={id} />
        <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Fase</span>
          <select key={co.stage} name="stage" defaultValue={co.stage} className="rounded-lg px-3 py-2">{schema.stageEnum.enumValues.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Waarde in € (excl. btw)</span>
          <input name="dealValue" inputMode="numeric" defaultValue={co.dealValue ?? ""} placeholder="4000" className="w-36 rounded-lg px-3 py-2" /></label>
        <Button variant="ghost">Opslaan</Button>
      </form>

      {typeof sp.vcfout === "string" && <p className="rounded-xl bg-red-400/10 px-4 py-3 text-sm text-red-300">{sp.vcfout}</p>}
      {sp.vc === "gestart" && <p className="rounded-xl bg-emerald-400/10 px-4 py-3 text-sm text-emerald-300">Scan gestart. Het rapport verschijnt hier vanzelf, meestal binnen 20–40 minuten.</p>}
      {co.websiteRequest && <LeadPanel co={co} met={met} meetings={timeline.filter((ev) => ev.type === "meeting_booked").map(toMeeting)} />}

      <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-6">
          {tasks.length > 0 && <Card title={`Te doen (${tasks.length})`}>
            <ul className="divide-y divide-line">{tasks.map((t) => (
              <li key={t.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1"><div className="text-sm font-medium">{t.title ?? t.kind}</div>
                  {t.body && <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{t.body}</p>}</div>
                <span className={`shrink-0 text-xs ${t.dueAt < today ? "text-amber-300" : "text-faint"}`}>{t.dueAt.toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}</span>
                <form action={completeTaskAction}><input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="outcome" value="done" /><input type="hidden" name="back" value={`/companies/${id}`} />
                  <button className="text-xs text-emerald-300 hover:underline">Klaar</button></form>
              </li>))}</ul>
          </Card>}

          <Card title="Tijdlijn">
            {timeline.length === 0 ? <p className="text-sm text-faint">Nog geen activiteit.</p> : (
              <ol className="space-y-4">{timeline.map((ev) => {
                const [label, icon] = eventLabel(ev.type);
                const detail = eventDetail(ev.type, ev.payload);
                return (
                  <li key={ev.id} className="flex gap-3 text-sm">
                    <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-panel2 text-xs">{icon}</span>
                    <div className="min-w-0 flex-1"><div><span className="font-medium">{label}</span>{nameOf(ev.contactId) && <span className="text-muted"> · {nameOf(ev.contactId)}</span>}</div>
                      {detail && <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted">{detail}</p>}</div>
                    <time className="shrink-0 text-xs text-faint" dateTime={ev.occurredAt.toISOString()}>{ago(ev.occurredAt)}</time>
                  </li>);
              })}</ol>)}
          </Card>

          <Card title="Waarom nu? (door een mens gecheckt)" right={<span className="text-xs text-faint">voedt hook + AI-concepten</span>}>
            <form action={saveCompanyFields} className="grid gap-3 md:grid-cols-2">
              <input type="hidden" name="companyId" value={id} />
              <div className="md:col-span-2"><Field label="Trigger: wat zie je, concreet?" name="trigger" textarea rows={2} defaultValue={co.trigger} placeholder="Zoekt een operations assistant (vacature 3 dec), nieuwe vestiging in Utrecht…" /></div>
              <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Type</span>
                <select name="triggerType" defaultValue={co.triggerType ?? ""} className="w-full rounded-lg px-3 py-2">
                  <option value="">–</option>{["hiring", "review", "launch", "funding", "growth", "website", "other"].map((t) => <option key={t}>{t}</option>)}
                </select></label>
              <Field label="Bron (link)" name="triggerUrl" defaultValue={co.triggerUrl} placeholder="https://…" />
              <div className="md:col-span-2"><Field label="Ze hebben opties: wat gebruiken/doen ze nu?" name="currentSolution" defaultValue={co.currentSolution} placeholder="Zapier + Google Sheets, eigen dev-team, bureau X…" /></div>
              <div className="md:col-span-2"><Field label="Notities" name="notes" textarea rows={3} defaultValue={co.notes} /></div>
              <div><Button>Opslaan</Button></div>
            </form>
          </Card>

          <Card title="✨ AI-research" right={<form action={researchCompanyAction}><input type="hidden" name="companyId" value={id} /><Button variant="ghost">{r ? "Opnieuw" : "Research met Claude"}</Button></form>}>
            {!r ? <p className="text-sm text-muted">Claude zet de Apollo-data om in feiten, mogelijke triggers, het beste format en redenen om dit bedrijf níet te mailen. Het verzint niets: wat niet in de data staat, is gemarkeerd als gok.</p> : (
              <div className="space-y-4 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-3xl font-semibold tabular-nums">{r.fit_score}<span className="text-base text-faint">/10</span></div>
                  <div className="flex-1 text-muted">{r.fit_reason}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-faint">Beste format:</span><Pill tone="accent">{FORMATS[r.best_format]?.name}</Pill><span className="text-xs text-muted">{r.why_format}</span></div>
                <div><div className="mb-1 text-xs text-faint">Feiten</div><ul className="space-y-1">{r.facts.map((f, i) => <li key={i}>· {f}</li>)}</ul></div>
                <div><div className="mb-1 text-xs text-faint">Gebruikt nu (waarschijnlijk)</div><p>{r.likely_current_solution}</p></div>
                {r.trigger_candidates.length > 0 && <div><div className="mb-1 text-xs text-faint">Mogelijke triggers – eerst checken</div>
                  <ul className="space-y-2">{r.trigger_candidates.map((t, i) => <li key={i} className="rounded-lg bg-white/[0.03] p-2"><Pill tone="accent">{t.type}</Pill> {t.observation}<div className="mt-1 text-xs text-faint">Check: {t.how_to_verify}</div></li>)}</ul></div>}
                {r.disqualifiers.length > 0 && <div><div className="mb-1 text-xs text-bad">Redenen om niet te mailen</div><ul className="space-y-1 text-muted">{r.disqualifiers.map((x, i) => <li key={i}>· {x}</li>)}</ul></div>}
              </div>)}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Segment" right={co.tier ? <Pill tone={co.tier === "A" ? "good" : co.tier === "B" ? "accent" : "neutral"}>{TIER_INFO[co.tier]?.name}{co.tierManual ? " · handmatig" : ""}</Pill> : null}>
            {co.tier && <p className="mb-3 text-sm text-muted">{TIER_INFO[co.tier]?.offer}</p>}
            {co.tierReasons && co.tierReasons.length > 0 && <ul className="mb-4 space-y-0.5 text-xs text-faint">{co.tierReasons.map((r) => <li key={r}>{r}</li>)}</ul>}
            <form action={saveCompanySegment} className="space-y-3">
              <input type="hidden" name="companyId" value={id} />
              <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Tier</span>
                <select name="tier" defaultValue={co.tierManual ? co.tier ?? "auto" : "auto"} className="w-full rounded-lg px-3 py-2">
                  <option value="auto">Automatisch (score)</option>{["A", "B", "C"].map((t) => <option key={t} value={t}>{TIER_INFO[t].name}</option>)}
                </select></label>
              <div className="flex flex-wrap gap-1">{co.labels.filter((l) => AUTO_PREFIXES.some((p) => l.startsWith(p))).map((l) => <span key={l} className="rounded-md px-1.5 py-0.5 text-[11px] text-muted ring-1 ring-inset ring-line">{l}</span>)}</div>
              <Field label="Eigen labels (komma's; de automatische hierboven worden zelf bijgehouden)" name="labels" defaultValue={co.labels.filter((l) => !AUTO_PREFIXES.some((p) => l.startsWith(p))).join(", ")} placeholder="warm-intro, partner, bron:event" />
              <Button variant="ghost">Opslaan</Button>
            </form>
          </Card>

          <Card title="Mail-domein (publieke DNS)" right={co.domain ? <form action={refreshSignalsAction}><input type="hidden" name="companyId" value={id} /><Button variant="ghost">{co.mailCheck ? "Opnieuw" : "Check"}</Button></form> : null}>
            {!co.mailCheck ? <p className="text-sm text-muted">Checkt SPF, DMARC en MX: wat elke mailserver ook ziet. Geen request naar hun website of app (dat is testen, en dat doen we pas na een getekende opdracht).</p> : (
              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2"><Pill tone={co.mailCheck.verdict === "ok" ? "good" : co.mailCheck.verdict === "spoofbaar" ? "bad" : "warn"}>{co.mailCheck.verdict}</Pill><span className="text-xs text-faint">mail via {co.mailCheck.provider} · {new Date(co.mailCheck.checkedAt).toLocaleDateString("nl-NL")}</span></div>
                {co.mailCheck.finding && <p className="rounded-lg bg-white/[0.03] p-2 text-xs"><span className="text-faint">{"{{mail_finding}}"} =</span> {co.mailCheck.finding}</p>}
                <KV items={[["SPF", <code key="s" className="break-all text-xs text-muted">{co.mailCheck.spf ?? "–"}</code>], ["DMARC", <code key="d" className="break-all text-xs text-muted">{co.mailCheck.dmarc ?? "–"}</code>]]} />
              </div>)}
          </Card>

          <Card title="security.txt (waar meld je een lek?)">
            {!co.securityTxt ? <p className="text-sm text-muted">Wordt bij de volgende signaal-check opgehaald. Alleen het publieke bestand /.well-known/security.txt (RFC 9116), verder niets van hun site.</p> : (
              <div className="space-y-2 text-sm">
                <div className="flex items-center gap-2"><Pill tone={co.securityTxt.status === "ok" ? "good" : co.securityTxt.status === "onbekend" ? "neutral" : "warn"}>{co.securityTxt.status}</Pill>
                  <span className="text-xs text-faint">{new Date(co.securityTxt.checkedAt).toLocaleDateString("nl-NL")}{co.securityTxt.url && <> · <a className="underline" href={safeUrl(co.securityTxt.url) ?? undefined} target="_blank" rel="noopener noreferrer">bekijk</a></>}</span></div>
                {co.securityTxt.finding && <p className="rounded-lg bg-white/[0.03] p-2 text-xs"><span className="text-faint">{"{{securitytxt_finding}}"} =</span> {co.securityTxt.finding}</p>}
                {co.securityTxt.contact.length > 0 && <KV items={[["Contact", <span key="c" className="break-all text-xs">{co.securityTxt.contact.join(", ")}</span>], ["Geldig tot", co.securityTxt.expires ?? "–"], ["Beleid", co.securityTxt.policy ?? "–"]]} />}
                {co.securityTxt.contact.length > 0 && <p className="text-xs text-faint">Dit adres is voor het melden van lekken, niet voor sales: niet in een sequence zetten.</p>}
              </div>)}
          </Card>

          <div id="vibecheck" /><Card title={(co.vibeCheckRun ?? co.vibeCheck)?.kind === "prescan" ? "🛡️ Gratis scan" : "🛡️ Vibe Check"} right={co.vibeCheckAt ? <span className="text-xs text-faint">{co.vibeCheckAt.toLocaleString("nl-NL", { dateStyle: "medium" })}</span> : null}>
            <div className="space-y-3 text-sm">
              {co.vibeCheck && (
                <div className="space-y-2">
                  <div className="flex items-center gap-3">{co.vibeCheck.grade && <div className="text-3xl font-semibold">{co.vibeCheck.grade}</div>}<p className="flex-1 text-muted">{co.vibeCheck.headline}</p></div>
                  <div className="flex flex-wrap gap-1.5">{SEV.filter(([k]) => co.vibeCheck!.counts[k as keyof typeof co.vibeCheck.counts]).map(([k, label, tone]) =>
                    <Pill key={k} tone={tone}>{co.vibeCheck!.counts[k as keyof typeof co.vibeCheck.counts]} {label}</Pill>)}</div>
                  {co.vibeCheck.reportUrl && <a href={safeUrl(co.vibeCheck.reportUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-xs text-violet-300 hover:underline">Rapport in Securitycheck ↗</a>}
                </div>)}
              {co.vibeCheckRun ? (
                <div className="rounded-lg border border-line px-3 py-2 text-xs text-muted">
                  <div className="flex items-center gap-2 text-ink"><span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" /> Scan loopt · niveau {co.vibeCheckRun.level} · {co.vibeCheckRun.domain}</div>
                  <div className="mt-1">Gestart {new Date(co.vibeCheckRun.startedAt).toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short" })} door {co.vibeCheckRun.startedBy} · {co.vibeCheckRun.kind === "prescan" ? "toestemming" : "opdracht getekend"} {co.vibeCheckRun.agreementDate}{co.vibeCheckRun.agreementRef ? ` (${co.vibeCheckRun.agreementRef})` : ""}</div>
                  {co.vibeCheckRun.scanUrl && <a href={safeUrl(co.vibeCheckRun.scanUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-violet-300 hover:underline">Live volgen in Securitycheck ↗</a>}
                  {runIsStale(co.vibeCheckRun) && <form action={clearVibeCheckRunAction} className="mt-2 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="companyId" value={id} />
                    <span className="text-amber-200">Al meer dan {RUN_STALE_HOURS} uur geen uitslag: kijk in Securitycheck of de scan vastliep.</span>
                    <Button variant="ghost" confirm="Deze scan vrijgeven? Komt de uitslag later alsnog binnen, dan wordt die gewoon gekoppeld.">Vrijgeven</Button>
                  </form>}
                </div>
              ) : !SIGNED_STAGES.includes(co.stage) ? (
                <p className="text-xs text-faint">Een volledige Vibe Check kan pas na een getekende opdracht (voorwaarden: geen test, ook geen &quot;even snel kijken&quot;). Zet het bedrijf op fase Vibe check zodra er getekend is.</p>
              ) : !securitycheckReady() ? (
                <p className="text-xs text-faint">De koppeling met Securitycheck staat nog niet aan. Tot dan: <a href={safeUrl(SECURITYCHECK_URL) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-violet-300 hover:underline">start de scan in Securitycheck ↗</a>; het rapport komt hier vanzelf binnen zodra die melding aan staat.</p>
              ) : (
                <form action={startVibeCheckAction} className="space-y-3">
                  <input type="hidden" name="companyId" value={id} />
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Opdracht getekend op" name="agreementDate" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
                    <Field label="Kenmerk (optioneel)" name="agreementRef" placeholder="offerte 2026-041" />
                  </div>
                  <div className="space-y-1 text-xs">
                    <label className="flex items-center gap-2"><input type="radio" name="level" value="1" defaultChecked /> Niveau 1 · passief: wat een browser ook ophaalt</label>
                    <label className="flex items-center gap-2"><input type="radio" name="level" value="2" /> Niveau 2 · actief: paden raden, eigen requests, shell</label>
                    <label className="ml-5 flex items-center gap-2 text-faint"><input type="checkbox" name="confirmActive" /> De klant tekende expliciet voor actief testen</label>
                  </div>
                  <label className="flex items-start gap-2 text-xs"><input type="checkbox" name="confirm" className="mt-0.5" /> <span>De klant heeft de opdracht getekend en toestemming gegeven om <b>{co.domain ?? "–"}</b> en subdomeinen te scannen. Dit gaat als toestemmingsbewijs mee naar Securitycheck.</span></label>
                  <Button>Vibe Check-scan starten</Button>
                </form>
              )}
            </div>
          </Card>
          {co.scan && (
            <Card title="🔎 Zelfscan" right={<span className="text-xs text-faint">{co.scanAt?.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short" })}</span>}>
              <div className="space-y-2 text-sm">
                {(co.scan.score != null || co.scan.grade) && <div className="text-3xl font-semibold">{co.scan.grade ?? co.scan.score}</div>}
                {co.scan.summary && <p className="text-muted">{co.scan.summary}</p>}
                {co.scan.findings && co.scan.findings.length > 0 && <ul className="space-y-1">{co.scan.findings.slice(0, 8).map((f, i) => <li key={i} className="text-xs">{f.severity && <Pill tone={/krit|crit|hoog|high/i.test(f.severity) ? "bad" : "neutral"}>{f.severity}</Pill>} {f.title}</li>)}</ul>}
                {co.scan.reportUrl && <a href={safeUrl(co.scan.reportUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-xs text-violet-300 hover:underline">Rapport ↗</a>}
              </div>
            </Card>)}

          <Card title={`People (${people.length})`}>
            {people.length === 0 ? <p className="text-sm text-faint">Nog geen personen.</p> : (
              <ul className="space-y-2">{people.map((p) => (
                <li key={p.id}><Link href={`/people/${p.id}`} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-white/[0.03]">
                  <Avatar name={`${p.firstName ?? ""} ${p.lastName ?? ""}`} src={(p.apolloData as { photo?: string } | null)?.photo} size={8} />
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{p.firstName} {p.lastName}</div><div className="truncate text-xs text-muted">{p.title}</div></div>
                  {p.role && p.role !== "other" && <Pill tone="accent">{ROLE_LABEL[p.role]}</Pill>}
                  {p.hook ? <Pill tone="good">hook</Pill> : p.hookDraft ? <Pill tone="accent">concept</Pill> : null}
                  <StageBadge stage={p.stage} />
                </Link></li>))}</ul>)}
          </Card>
          <Card title="Apollo">
            <KV items={[
              ["Omschrijving", e.description && <span className="text-muted">{e.description}</span>],
              ["Opgericht", e.founded], ["Omzet", e.revenue], ["Funding", [e.funding, e.fundingStage].filter(Boolean).join(" · ")], ["Laatste ronde", e.lastFundingDate],
              ["LinkedIn", co.linkedinUrl && <a href={safeUrl(co.linkedinUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-violet-300 hover:underline">pagina ↗</a>],
              ["Land", co.country],
            ]} />
            {e.tech && e.tech.length > 0 && <div className="mt-4"><div className="mb-1.5 text-xs text-faint">Tech stack</div><div className="flex flex-wrap gap-1.5">{e.tech.map((t) => <Pill key={t}>{t}</Pill>)}</div></div>}
            {e.keywords && e.keywords.length > 0 && <div className="mt-3"><div className="mb-1.5 text-xs text-faint">Keywords</div><div className="flex flex-wrap gap-1.5">{e.keywords.map((t) => <Pill key={t}>{t}</Pill>)}</div></div>}
          </Card>
        </div>
      </div>
    </>
  );
}
