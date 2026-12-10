import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Table, A } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Campaigns() {
  const rows = await db().select({ c: schema.campaigns, g: schema.targetGroups }).from(schema.campaigns)
    .leftJoin(schema.targetGroups, eq(schema.campaigns.targetGroupId, schema.targetGroups.id)).orderBy(desc(schema.campaigns.createdAt));
  return (
    <>
      <h1 className="text-2xl font-semibold">Campagnes</h1>
      <Card title="Alle campagnes">
        <Table head={["Naam", "Doelgroep", "Status", "Daglimiet"]} empty="Maak een campagne aan vanuit een doelgroep."
          rows={rows.map(({ c, g }) => [<A key="a" href={`/campaigns/${c.id}`}>{c.name}</A>, g?.name ?? "–", c.status, c.dailyNewContactLimit])} />
      </Card>
    </>
  );
}
