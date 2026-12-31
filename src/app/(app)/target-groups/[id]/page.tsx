import { isUuid } from "@/lib/ids";
import { eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, A, Button, Field, StageBadge, Pill, Stat } from "@/components/ui";
import { TIER_INFO } from "@/lib/signals";
import { CREDITS_PER_COMPANY, COMPANIES_PER_PAGE, PRESETS } from "@/lib/presets";
import { runSourcing, resetSourcing, appendToList, reviewListItem, deleteTargetGroup, createCampaign, refreshSignalsAction } from "../../actions";

export const dynamic = "force-dynamic";
// Sourcen van meerdere pagina's kan even duren (Apollo + DNS-checks).
export const maxDuration = 300;

export default async function TargetGroup({ params, searchParams }: PageProps<"/target-groups/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const d = db();
  const LIMIT = 500;
  const [[g], [{ month }], boxes, rows, [{ members }]] = await Promise.all([
    d.select().from(schema.targetGroups).where(eq(schema.targetGroups.id, id)),
    d.select({ month: sql<number>`count(*)::int` }).from(schema.contacts).where(sql`${schema.contacts.email} is not null and ${schema.contacts.createdAt} >= date_trunc('month', now())`),
    d.select({ id: schema.mailboxes.id, email: schema.mailboxes.email }).from(schema.mailboxes).where(eq(schema.mailboxes.active, true)),
    d.select({
    co: schema.companies,
    contacts: sql<number>`(select count(*)::int from contacts c where c.company_id = ${schema.companies.id})`,
    verified: sql<number>`(select count(*)::int from contacts c where c.company_id = ${schema.companies.id} and c.email_status = 'verified')`,
    founder: sql<boolean>`exists (select 1 from contacts c where c.company_id = ${schema.companies.id} and c.role in ('founder','founder_tech'))`,
    tech: sql<boolean>`exists (select 1 from contacts c where c.company_id = ${schema.companies.id} and c.role in ('tech','founder_tech'))`,
    linkedin: sql<boolean>`exists (select 1 from contacts c where c.company_id = ${schema.companies.id} and c.linkedin_url is not null)`,
  }).from(schema.targetGroupMembers).innerJoin(schema.companies, eq(schema.targetGroupMembers.companyId, schema.companies.id))
    .where(eq(schema.targetGroupMembers.targetGroupId, id)).limit(LIMIT),
    d.select({ members: sql<number>`count(*)::int` }).from(schema.targetGroupMembers).where(eq(schema.targetGroupMembers.targetGroupId, id)),
  ]);
  if (!g) notFound();
  const done = typeof sp.bedrijven === "string";
  // Apollo telt het totaal bij de eerste run; daarvoor alleen de schatting uit het recept.
  const preset = Object.values(PRESETS).find((p) => p.label === g.label);
  const total = g.apolloTotal;
  // Oude groepen (null): positie schatten uit het aantal bedrijven, net als bij het sourcen.
  const fetched = g.sourcedPages != null ? g.sourcedPages * COMPANIES_PER_PAGE : Math.floor(members / COMPANIES_PER_PAGE) * COMPANIES_PER_PAGE;
  const left = total != null ? Math.max(0, total - fetched) : null;
  const pagesLeft = left != null ? Math.ceil(left / COMPANIES_PER_PAGE) : null;
  const list = g.importList;
  const listOpen = list?.filter((x) => x.status === "open").length ?? 0;
  const complete = list ? listOpen === 0 : total != null && left === 0;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{g.name}</h1>
      {g.angle && <p className="text-sm text-muted">{g.angle}</p>}
      {g.label && <p className="text-xs text-faint">Bedrijven uit deze groep krijgen het label <A href={`/companies?label=${encodeURIComponent(`groep:${g.label}`)}`}>groep:{g.label}</A>, plus automatisch sector-, stack- en mail-labels.</p>}
      {typeof sp.sourcefout === "string" && <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm">Sourcen mislukt: {sp.sourcefout}. Wat al binnen was, is bewaard.</div>}
      {!done && rows.length === 0 && typeof sp.sourcefout !== "string" && <div className="rounded-xl border border-line bg-panel px-4 py-3 text-sm">Deze groep is nog leeg. Klik hieronder op <b>Sourcen</b> om de eerste {COMPANIES_PER_PAGE} bedrijven en hun beslissers uit Apollo te halen (± 1 minuut per 25 bedrijven).</div>}
      {typeof sp.uitgesloten === "string" && <div className="rounded-xl border border-line bg-panel px-4 py-3 text-sm">⛔ {String(sp.nuit)} security-/pentestbedrijf(en) overgeslagen en geblokkeerd: {sp.uitgesloten}.</div>}
      {done && <div className="rounded-xl border border-line bg-panel px-4 py-3 text-sm">✓ Gesourcet: <b>{String(sp.bedrijven)}</b> bedrijven, <b>{String(sp.contacten)}</b> beslissers, <b>{String(sp.credits)}</b> e-mailadressen onthuld (≈ credits). {sp.deels ? " De tijd per klik was op, klik nog eens om verder te gaan." : " Volgende stap: campagne aanmaken hieronder."}</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {["A", "B", "C"].map((t) => <Stat key={t} label={TIER_INFO[t].name} value={rows.filter((r) => r.co.tier === t).length} sub={TIER_INFO[t].offer.split(".")[0]} />)}
        <Stat label="Domein spoofbaar" value={rows.filter((r) => r.co.mailCheck?.verdict === "spoofbaar").length} sub="{{mail_finding}} beschikbaar" />
        <Stat label="Geen geldige security.txt" value={rows.filter((r) => r.co.securityTxt && !["ok", "onbekend"].includes(r.co.securityTxt.status)).length} sub={`{{securitytxt_finding}} · ${rows.filter((r) => !r.co.securityTxt).length} nog niet gecheckt`} />
        <div className="flex items-center"><form action={refreshSignalsAction}><input type="hidden" name="targetGroupId" value={id} /><Button variant="ghost">↻ Signalen verversen</Button></form></div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Sourcen uit Apollo">
          <form action={runSourcing} className="space-y-3">
            <input type="hidden" name="targetGroupId" value={id} />
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-line px-2 py-2"><div className="text-lg font-semibold">{total ?? (preset ? `± ${Math.round(preset.approx / 2)}` : "?")}</div><div className="text-[11px] text-muted">{total != null ? "in Apollo" : "geschat, telt bij 1e klik"}</div></div>
              <div className="rounded-lg border border-line px-2 py-2"><div className="text-lg font-semibold">{members}</div><div className="text-[11px] text-muted">binnen</div></div>
              <div className="rounded-lg border border-line px-2 py-2"><div className="text-lg font-semibold">{list ? listOpen : left ?? "?"}</div><div className="text-[11px] text-muted">{pagesLeft != null ? `nog te halen (${pagesLeft} pag.)` : "nog te halen"}</div></div>
            </div>
            {complete
              ? <p className="text-sm text-muted">Alles uit deze doelgroep is binnen. Over een paar weken kun je opnieuw beginnen bij pagina 1 om nieuwe bedrijven te vinden.</p>
              : <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Hoeveel bedrijven nu ophalen{!list && fetched > 0 ? ` (gaat verder na de eerste ${fetched})` : ""}</span>
                  <select name="pages" defaultValue="1" className="w-full rounded-lg px-3 py-2">
                    {[1, 2, 4].map((n) => <option key={n} value={n}>{n * COMPANIES_PER_PAGE} bedrijven · ≈ {n * COMPANIES_PER_PAGE * CREDITS_PER_COMPANY} credits · ± {n} min</option>)}
                  </select></label>}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reveal" defaultChecked /> E-mailadressen onthullen (kost Apollo-credits)</label>
            <div className="rounded-lg border border-line px-3 py-2 text-xs text-muted">
              <div><b className="text-ink">Kosten:</b> ≈ {CREDITS_PER_COMPANY} credits per bedrijf (e-mail van founder + CTO; alleen gevonden adressen tellen). Namen en titels zoeken is gratis.</div>
              {!list && left != null && left > 0 && <div className="mt-1">De rest van deze doelgroep ({left} bedrijven) kost ≈ <b className="text-ink">{left * CREDITS_PER_COMPANY}</b> credits.</div>}
              <div className="mt-1">Deze maand via het CRM onthuld: <b className="text-ink">{month}</b> e-mailadressen. Je exacte saldo staat in Apollo onder Settings → Plans & Credits.</div>
            </div>
            {!complete && <Button>Sourcen</Button>}
          </form>
          {!list && fetched > 0 && <form action={resetSourcing} className="mt-2"><input type="hidden" name="targetGroupId" value={id} /><Button variant="ghost" confirm="Opnieuw vanaf pagina 1? Bedrijven die er al in staan blijven staan; nieuwe lookups kosten weer credits.">↺ Opnieuw vanaf pagina 1</Button></form>}
        </Card>
        <Card title="Campagne starten voor deze doelgroep">
          <form action={createCampaign} className="space-y-3">
            <input type="hidden" name="targetGroupId" value={id} />
            <Field label="Naam" name="name" defaultValue={g.name} />
            <Field label="Max nieuwe contacten per dag" name="dailyNewContactLimit" type="number" defaultValue={25} />
            <div className="text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">LinkedIn-stappen voor</span>
              <div className="flex gap-4">{["A", "B", "C"].map((t) => <label key={t} className="flex items-center gap-1.5"><input type="checkbox" name="linkedinTiers" value={t} defaultChecked={t === "A"} /> tier {t}</label>)}</div>
              <span className="mt-1 block text-xs text-faint">Andere tiers krijgen alleen de mails. Geen vinkje = LinkedIn voor iedereen.</span></div>
            <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Verstuurt vanaf</span>
              <select name="mailboxId" defaultValue="" className="w-full rounded-lg px-3 py-2">
                <option value="">Verdelen over alle mailboxen ({boxes.length})</option>
                {boxes.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}
              </select></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="starter" defaultChecked className="mt-1" />
              <span>Met startpakket: 5 kant-en-klare varianten (founder, mailcheck, CTO zonder en CTO mét link in de eerste mail, en security.txt), elk met mail + LinkedIn in 6 stappen. Aan te passen in de campagne.</span></label>
            <Button>Campagne aanmaken</Button>
          </form>
        </Card>
      </div>
      {list && <Card title={`Lijst (${list.length} regels)`} right={<span className="text-xs text-faint">{list.filter((x) => x.status === "found").length} gevonden · {list.filter((x) => x.status === "not_found").length} niet gevonden · {list.filter((x) => x.status === "excluded").length} uitgesloten{list.some((x) => x.status === "review") ? ` · ${list.filter((x) => x.status === "review").length} controleren` : ""} · {listOpen} open</span>}>
        <Table head={["Regel", "Gevonden als", "Haakje", "Status"]} rows={list.map((x, i) => [
          x.url ? <A key="q" href={x.url}>{x.q}</A> : x.q,
          x.matched ? <span key="m">{x.companyId ? <A href={`/companies/${x.companyId}`}>{x.matched}</A> : x.matched} <span className="text-xs text-faint">{x.matchedDomain}</span>{!x.exact && <Pill tone="accent">controleren</Pill>}</span> : "–",
          <span key="h" className="text-xs text-muted">{x.hook ?? "–"}</span>,
          x.status === "found" ? <Pill key="s" tone="good">binnen</Pill> : x.status === "not_found" ? <Pill key="s" tone="neutral">niet in Apollo</Pill> : x.status === "excluded" ? <Pill key="s" tone="neutral">uitgesloten</Pill>
            : x.status === "review" ? <span key="s" className="flex flex-wrap items-center gap-1.5"><span className="text-xs text-muted">Zelfde bedrijf?</span>
              {[["1", "Klopt"], ["0", "Verkeerd"]].map(([ok, label]) => <form key={ok} action={reviewListItem}><input type="hidden" name="targetGroupId" value={id} /><input type="hidden" name="index" value={i} /><input type="hidden" name="ok" value={ok} /><Button variant="ghost">{label}</Button></form>)}</span>
            : <Pill key="s" tone="neutral">open</Pill>])} />
        <form action={appendToList} className="mt-3 space-y-2"><input type="hidden" name="targetGroupId" value={id} />
          <Field label="Regels toevoegen (naam of domein ; haakje ; link)" name="list" textarea /><Button variant="ghost">Toevoegen</Button></form>
      </Card>}
      {rows.length > 0 && (() => {
        const ready = rows.filter((r) => r.verified > 0).length;
        const q = [
          ["Bedrijven", rows.length, members > rows.length ? `eerste ${LIMIT} van ${members}` : ""],
          ["Met domein", rows.filter((r) => r.co.domain).length, "nodig voor mailcheck en scan"],
          ["Founder/CEO gevonden", rows.filter((r) => r.founder).length, ""],
          ["CTO/tech gevonden", rows.filter((r) => r.tech).length, ""],
          ["Geverifieerd e-mailadres", ready, "alleen deze worden gemaild"],
          ["LinkedIn-profiel", rows.filter((r) => r.linkedin).length, "voor de LinkedIn-stappen"],
        ] as const;
        return <Card title="Datakwaliteit" right={<span className="text-xs text-faint">{ready} van {rows.length} bedrijven klaar om te mailen</span>}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-6">{q.map(([l, v, sub]) => <Stat key={l} label={l} value={`${v}`} sub={l === "Bedrijven" ? String(sub) : `${Math.round((Number(v) / rows.length) * 100)}%${sub ? ` · ${sub}` : ""}`} />)}</div>
        </Card>;
      })()}
      <Card title={members > rows.length ? `Bedrijven (eerste ${LIMIT} van ${members})` : `Bedrijven (${members})`}>
        <Table head={["Bedrijf", "Tier", "Labels", "FTE", "Contacten", "Geverifieerd", "Fase"]}
          rows={[...rows].sort((a, b) => (a.co.tier ?? "Z").localeCompare(b.co.tier ?? "Z")).map(({ co, contacts, verified }) => [<A key="a" href={`/companies/${co.id}`}>{co.name}</A>,
            co.tier ? <Pill key="t" tone={co.tier === "A" ? "good" : co.tier === "B" ? "accent" : "neutral"}>{co.tier}</Pill> : "–",
            <span key="l" className="text-xs text-muted">{co.labels.slice(0, 4).join(" · ")}</span>, co.employeeCount ?? "–", contacts, verified, <StageBadge key="s" stage={co.stage} />])} />
      </Card>
      <form action={deleteTargetGroup} className="flex items-center gap-3 text-xs text-faint"><input type="hidden" name="targetGroupId" value={id} />
        <Button variant="ghost" confirm="Deze doelgroep verwijderen? Bedrijven en contacten blijven in het CRM; campagnes op deze groep schrijven daarna niemand nieuw meer in.">Doelgroep verwijderen</Button><span>De bedrijven en contacten blijven in het CRM; alleen deze groep verdwijnt.</span></form>
    </>
  );
}
