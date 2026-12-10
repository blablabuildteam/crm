import { eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, A, Button, Field, StageBadge, Pill, Stat } from "@/components/ui";
import { TIER_INFO } from "@/lib/signals";
import { runSourcing, createCampaign, refreshSignalsAction } from "../../actions";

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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {["A", "B", "C"].map((t) => <Stat key={t} label={TIER_INFO[t].name} value={rows.filter((r) => r.co.tier === t).length} sub={TIER_INFO[t].offer.split(".")[0]} />)}
        <Stat label="Domein spoofbaar" value={rows.filter((r) => r.co.mailCheck?.verdict === "spoofbaar").length} sub="{{mail_finding}} beschikbaar" />
        <div className="flex items-center"><form action={refreshSignalsAction}><input type="hidden" name="targetGroupId" value={id} /><Button variant="ghost">↻ Signalen verversen</Button></form></div>
      </div>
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
            <Field label="Max nieuwe contacten per dag" name="dailyNewContactLimit" type="number" defaultValue={15} />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="starter" defaultChecked className="mt-1" />
              <span>Met startpakket: 3 kant-en-klare varianten (founder, CTO, mailcheck), elk met mail + LinkedIn in 6 stappen. Aan te passen in de campagne.</span></label>
            <Button>Campagne aanmaken</Button>
          </form>
        </Card>
      </div>
      <Card title={`Bedrijven (${rows.length})`}>
        <Table head={["Bedrijf", "Tier", "Labels", "FTE", "Contacten", "Geverifieerd", "Fase"]}
          rows={[...rows].sort((a, b) => (a.co.tier ?? "Z").localeCompare(b.co.tier ?? "Z")).map(({ co, contacts, verified }) => [<A key="a" href={`/companies/${co.id}`}>{co.name}</A>,
            co.tier ? <Pill key="t" tone={co.tier === "A" ? "good" : co.tier === "B" ? "accent" : "neutral"}>{co.tier}</Pill> : "–",
            <span key="l" className="text-xs text-muted">{co.labels.slice(0, 4).join(" · ")}</span>, co.employeeCount ?? "–", contacts, verified, <StageBadge key="s" stage={co.stage} />])} />
      </Card>
    </>
  );
}
