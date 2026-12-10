import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Stat, Table, A, Button, StageBadge, pct } from "@/components/ui";
import { syncNow } from "./actions";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const d = db();
  const [counts] = await d.select({
    companies: sql<number>`(select count(*)::int from companies)`,
    contacts: sql<number>`(select count(*)::int from contacts)`,
    contacted: sql<number>`(select count(distinct contact_id)::int from events where type='sent')`,
    opened: sql<number>`(select count(distinct contact_id)::int from events where type='opened')`,
    replied: sql<number>`(select count(distinct contact_id)::int from events where type='replied')`,
    positive: sql<number>`(select count(distinct contact_id)::int from events where type='positive_reply')`,
    meetings: sql<number>`(select count(distinct contact_id)::int from events where type='meeting_booked')`,
    bounced: sql<number>`(select count(distinct contact_id)::int from events where type='bounced')`,
  }).from(sql`(select 1) x`);

  const recent = await d.select({ ev: schema.events, c: schema.contacts, co: schema.companies }).from(schema.events)
    .leftJoin(schema.contacts, eq(schema.events.contactId, schema.contacts.id))
    .leftJoin(schema.companies, eq(schema.events.companyId, schema.companies.id))
    .where(sql`${schema.events.type} in ('replied','positive_reply','meeting_booked','clicked','unsubscribed','bounced')`)
    .orderBy(desc(schema.events.occurredAt)).limit(25);

  const hot = await d.select({ c: schema.contacts, co: schema.companies }).from(schema.contacts)
    .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id))
    .where(sql`${schema.contacts.stage} in ('positive','engaged')`).orderBy(desc(schema.contacts.updatedAt)).limit(15);

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <form action={syncNow}><Button variant="ghost">Nu synchroniseren met Apollo</Button></form>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
        <Stat label="Bedrijven" value={counts.companies} />
        <Stat label="Contacten" value={counts.contacts} />
        <Stat label="Benaderd" value={counts.contacted} />
        <Stat label="Geopend*" value={counts.opened} sub={pct(counts.opened, counts.contacted)} />
        <Stat label="Replies" value={counts.replied} sub={pct(counts.replied, counts.contacted)} />
        <Stat label="Positief" value={counts.positive} sub={pct(counts.positive, counts.contacted)} />
        <Stat label="Vibe checks" value={counts.meetings} sub={pct(counts.meetings, counts.contacted)} />
        <Stat label="Bounces" value={counts.bounced} sub={pct(counts.bounced, counts.contacted)} />
      </div>
      <p className="text-xs text-zinc-500">* Opens zijn onbetrouwbaar (Apple Mail Privacy Protection, beveiligingsscanners). Stuur op replies en vibe checks.</p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Hete leads">
          <Table head={["Naam", "Bedrijf", "Fase"]} empty="Nog geen hete leads."
            rows={hot.map(({ c, co }) => [<A key="n" href={`/contacts/${c.id}`}>{c.firstName} {c.lastName}</A>, co?.name ?? "–", <StageBadge key="s" stage={c.stage} />])} />
        </Card>
        <Card title="Recente signalen">
          <Table head={["Wanneer", "Wat", "Wie"]} empty="Nog geen activiteit."
            rows={recent.map(({ ev, c, co }) => [ev.occurredAt.toLocaleString("nl-NL"), ev.type.replace("_", " "),
              c ? <A key="c" href={`/contacts/${c.id}`}>{c.firstName} {c.lastName} · {co?.name}</A> : "–"])} />
        </Card>
      </div>
    </>
  );
}
