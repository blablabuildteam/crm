import { desc, ilike, or, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, Table, A, StageBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Companies({ searchParams }: PageProps<"/companies">) {
  const { q } = await searchParams;
  const term = typeof q === "string" ? q : "";
  const d = db();
  const rows = await d.select({ c: schema.contacts, co: schema.companies }).from(schema.contacts)
    .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id))
    .where(term ? or(ilike(schema.companies.name, `%${term}%`), ilike(schema.contacts.email, `%${term}%`), ilike(schema.contacts.lastName, `%${term}%`)) : undefined)
    .orderBy(desc(schema.contacts.updatedAt)).limit(200);
  return (
    <>
      <h1 className="text-2xl font-semibold">Bedrijven & contacten</h1>
      <form><input name="q" defaultValue={term} placeholder="Zoek op bedrijf, naam of e-mail" className="w-full rounded-lg border border-zinc-300 px-3 py-2" /></form>
      <Card>
        <Table head={["Contact", "Functie", "Bedrijf", "E-mail", "Fase"]}
          rows={rows.map(({ c, co }) => [<A key="a" href={`/contacts/${c.id}`}>{c.firstName} {c.lastName}</A>, c.title ?? "–", co?.name ?? "–",
            <span key="e">{c.email ?? "–"} <span className="text-xs text-zinc-400">{c.emailStatus}</span></span>, <StageBadge key="s" stage={c.stage} />])} />
      </Card>
    </>
  );
}
