import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Table, A, PageHeader, Pill } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Campaigns() {
  const rows = await db().select({
    c: schema.campaigns, g: schema.targetGroups,
    variants: sql<number>`(select count(*)::int from variants v where v.campaign_id = ${schema.campaigns.id})`,
    enrolled: sql<number>`(select count(*)::int from enrollments e where e.campaign_id = ${schema.campaigns.id})`,
  }).from(schema.campaigns)
    .leftJoin(schema.targetGroups, eq(schema.campaigns.targetGroupId, schema.targetGroups.id)).orderBy(desc(schema.campaigns.createdAt));
  return (
    <>
      <PageHeader eyebrow="Outreach" title="Campagnes" sub="Een campagne = één doelgroep met varianten die tegen elkaar strijden." />
      <Card>
        <Table head={["Campagne", "Doelgroep", "Varianten", "Ingeschreven", "Status", "Daglimiet"]} empty="Maak een campagne aan vanuit een doelgroep."
          rows={rows.map(({ c, g, variants, enrolled }) => [<A key="a" href={`/campaigns/${c.id}`}>{c.name}</A>, <span key="g" className="text-muted">{g?.name ?? "–"}</span>, variants, enrolled,
            <Pill key="s" tone={c.status === "active" ? "good" : "neutral"}>{c.status}</Pill>, c.dailyNewContactLimit])} />
      </Card>
    </>
  );
}
