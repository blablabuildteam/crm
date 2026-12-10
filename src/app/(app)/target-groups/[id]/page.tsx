import { eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, A, Button, Field, StageBadge } from "@/components/ui";
import { runSourcing, createCampaign } from "../../actions";

export const dynamic = "force-dynamic";

export default async function TargetGroup({ params }: PageProps<"/target-groups/[id]">) {
  const { id } = await params;
  const d = db();
  const [g] = await d.select().from(schema.targetGroups).where(eq(schema.targetGroups.id, id));
  if (!g) notFound();
  const rows = await d.select({
    co: schema.companies,
    contacts: sql<number>`(select count(*)::int from contacts c where c.company_id = ${schema.companies.id})`,
    verified: sql<number>`(select count(*)::int from contacts c where c.company_id = ${schema.companies.id} and c.email_status = 'verified')`,
  }).from(schema.targetGroupMembers).innerJoin(schema.companies, eq(schema.targetGroupMembers.companyId, schema.companies.id))
    .where(eq(schema.targetGroupMembers.targetGroupId, id)).limit(500);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{g.name}</h1>
      {g.angle && <p className="text-sm text-muted">{g.angle}</p>}
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Sourcen uit Apollo">
          <form action={runSourcing} className="space-y-3">
            <input type="hidden" name="targetGroupId" value={id} />
            <Field label="Aantal pagina's (25 bedrijven per pagina)" name="pages" type="number" defaultValue={1} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reveal" defaultChecked /> E-mailadressen onthullen (kost Apollo-credits)</label>
            <Button>Sourcen</Button>
          </form>
        </Card>
        <Card title="Campagne starten voor deze doelgroep">
          <form action={createCampaign} className="space-y-3">
            <input type="hidden" name="targetGroupId" value={id} />
            <Field label="Naam" name="name" defaultValue={`${g.name} – vibe check`} />
            <Field label="Max nieuwe contacten per dag" name="dailyNewContactLimit" type="number" defaultValue={30} />
            <Button>Campagne aanmaken</Button>
          </form>
        </Card>
      </div>
      <Card title={`Bedrijven (${rows.length})`}>
        <Table head={["Bedrijf", "Branche", "FTE", "Plaats", "Contacten", "Geverifieerd", "Fase"]}
          rows={rows.map(({ co, contacts, verified }) => [<A key="a" href={`/companies/${co.id}`}>{co.name}</A>, co.industry ?? "–", co.employeeCount ?? "–", co.city ?? "–", contacts, verified, <StageBadge key="s" stage={co.stage} />])} />
      </Card>
    </>
  );
}
