import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Table, A, Button, Field } from "@/components/ui";
import { createTargetGroup } from "../actions";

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
      <Card title="Nieuwe doelgroep">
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
