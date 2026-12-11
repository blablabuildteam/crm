import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Table, A, Button, Field } from "@/components/ui";
import { createTargetGroup, createTargetGroupFromPreset, createListGroup } from "../actions";
import { PRESETS, PRESET_CATS, CREDITS_PER_COMPANY, COMPANIES_PER_PAGE, type PresetCat } from "@/lib/presets";
import { ANGLES } from "@/lib/angles";

export const dynamic = "force-dynamic";

const example = JSON.stringify({
  organization_locations: ["Netherlands"],
  organization_num_employees_ranges: ["11,50", "51,200"],
  q_organization_keyword_tags: ["saas", "software"],
  people: { person_seniorities: ["founder", "owner", "c_suite"], person_titles: ["CEO", "Founder", "COO"] },
}, null, 2);

export default async function TargetGroups() {
  const groups = await db().select({
    g: schema.targetGroups,
    companies: sql<number>`(select count(*)::int from target_group_members m where m.target_group_id = ${schema.targetGroups.id})`,
  }).from(schema.targetGroups).orderBy(desc(schema.targetGroups.createdAt));
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Doelgroepen</h1>
      <Card title="Alle doelgroepen">
        <Table head={["Naam", "Label", "Bedrijven", "Invalshoek"]} rows={groups.map(({ g, companies }) => [<A key="a" href={`/target-groups/${g.id}`}>{g.name}</A>,
          g.label ? <A key="l" href={`/companies?label=${encodeURIComponent(`groep:${g.label}`)}`} className="text-xs">groep:{g.label}</A> : "–", companies, g.angle ?? "–"])} />
      </Card>
      <Card title="Zoekrecepten voor de vibe check" right={<span className="text-xs text-faint">doelgroep maken kost niets · credits pas bij sourcen</span>}>
        <p className="mb-4 text-sm text-muted">Aantallen = beslissers (founder/CEO + CTO) in Apollo, NL; bedrijven ≈ de helft. Sourcen: {COMPANIES_PER_PAGE} bedrijven per pagina ≈ {COMPANIES_PER_PAGE * CREDITS_PER_COMPANY} e-mail-credits (alleen founder + CTO). Een bedrijf kan in meerdere groepen zitten: het krijgt dan alle groep-labels, maar krijgt nooit twee sequences tegelijk.</p>
        <div className="space-y-6">{(Object.keys(PRESET_CATS) as PresetCat[]).map((cat) => (
          <div key={cat}>
            <div className="mb-2"><span className="font-medium">{PRESET_CATS[cat].name}</span> <span className="text-xs text-faint">· {PRESET_CATS[cat].why}</span></div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{Object.entries(PRESETS).filter(([, p]) => p.cat === cat).map(([k, p]) => (
              <form key={k} action={createTargetGroupFromPreset} className="flex flex-col rounded-xl border border-line p-4">
                <input type="hidden" name="preset" value={k} />
                <div className="font-medium">{p.name}</div>
                <p className="mt-1 flex-1 text-sm text-muted">{p.why}</p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-faint">
                  <span>≈ {p.approx.toLocaleString("nl-NL")} beslissers · ≈ {Math.round(p.approx / 2).toLocaleString("nl-NL")} bedrijven</span>
                  <span>Angle: {ANGLES[p.angle]?.name}</span><span>Label: groep:{p.label}</span>
                </div>
                <div className="mt-3"><Button variant="ghost">Maak doelgroep</Button></div>
              </form>))}</div>
          </div>))}</div>
      </Card>
      <Card title="Doelgroep uit een eigen lijst" right={<span className="text-xs text-faint">bv. gasten van een podcast of tv-programma</span>}>
        <form action={createListGroup} className="grid gap-3 md:grid-cols-2">
          <Field label="Naam" name="name" placeholder="Dutch Dragons · gasten" />
          <Field label="Label (groep:…)" name="label" placeholder="dutch-dragons" />
          <div className="md:col-span-2"><Field label="Invalshoek / waarom deze mensen (gaat mee naar Claude voor de opener)" name="angle" textarea placeholder="Stonden in de schijnwerpers met hun bedrijf: meer bezoekers, meer aandacht, ook van mensen met verkeerde bedoelingen." /></div>
          <div className="md:col-span-2"><Field label="Eén bedrijf per regel: naam of domein ; haakje ; link (haakje en link optioneel)" name="list" textarea
            placeholder={"skins.nl ; Philip was te gast in Dutch Dragons #97 ; https://podimo.com/...\nFilling Pieces ; Guillaume in Dutch Dragons #111\nmila-health.nl"} /></div>
          <div className="text-xs text-muted md:col-span-2">Het haakje komt bij het bedrijf als trigger en is in mails te gebruiken als <code>{"{{trigger}}"}</code>. Een domein wordt exact gevonden, een naam is een gok: controleer die op de doelgroeppagina. Security-/pentestbedrijven worden overgeslagen. Credits pas bij Sourcen, ≈ {CREDITS_PER_COMPANY} per bedrijf.</div>
          <div><Button>Lijst aanmaken</Button></div>
        </form>
      </Card>
      <Card title="Nieuwe doelgroep (eigen filters)">
        <form action={createTargetGroup} className="grid gap-3 md:grid-cols-2">
          <Field label="Naam" name="name" placeholder="SaaS NL 11-200 fte – founders" />
          <Field label="Omschrijving" name="description" />
          <div className="md:col-span-2"><Field label="Invalshoek / pijn (gaat mee naar Claude voor de opener)" name="angle" textarea placeholder="Groeiende SaaS-teams die AI willen inzetten maar niet weten waar te beginnen..." /></div>
          <div className="md:col-span-2"><Field label="Apollo-filters (JSON; 'people' = filters voor personen)" name="apolloFilters" textarea defaultValue={example} /></div>
          <div><Button>Aanmaken</Button></div>
        </form>
      </Card>
    </>
  );
}
