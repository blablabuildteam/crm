import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Table, A, Button, Field } from "@/components/ui";
import { createTargetGroup, createTargetGroupFromPreset } from "../actions";
import { PRESETS } from "@/lib/presets";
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
        <Table head={["Naam", "Bedrijven", "Invalshoek"]} rows={groups.map(({ g, companies }) => [<A key="a" href={`/target-groups/${g.id}`}>{g.name}</A>, companies, g.angle ?? "–"])} />
      </Card>
      <Card title="Zoekrecepten voor de vibe check" right={<span className="text-xs text-faint">één klik = doelgroep met Apollo-filters en angle</span>}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{Object.entries(PRESETS).map(([k, p]) => (
          <form key={k} action={createTargetGroupFromPreset} className="flex flex-col rounded-xl border border-line p-4">
            <input type="hidden" name="preset" value={k} />
            <div className="font-medium">{p.name}</div>
            <p className="mt-1 flex-1 text-sm text-muted">{p.why}</p>
            <div className="mt-2 text-xs text-faint">Angle: {ANGLES[p.angle]?.name}</div>
            <div className="mt-3"><Button variant="ghost">Maak doelgroep</Button></div>
          </form>))}</div>
        <p className="mt-3 text-xs text-faint">Volgorde: sweet spot → stack + vacatures → gevoelige data → moderne stack breed. Bureaus is een apart spoor (partners, ander bericht). Begin met 1 pagina per recept: e-mails onthullen kost Apollo-credits.</p>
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
