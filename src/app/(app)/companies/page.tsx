import { and, desc, ilike, or, sql, type SQL } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { Card, Table, StageBadge, PageHeader, Pill, STAGE_LABEL } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Companies({ searchParams }: PageProps<"/companies">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const stage = typeof sp.stage === "string" ? sp.stage : "";
  const co = schema.companies;
  const where: (SQL | undefined)[] = [
    q ? or(ilike(co.name, `%${q}%`), ilike(co.domain, `%${q}%`), ilike(co.industry, `%${q}%`)) : undefined,
    stage ? sql`${co.stage} = ${stage}` : undefined,
  ];
  const rows = await db().select({
    co,
    people: sql<number>`(select count(*)::int from contacts c where c.company_id = ${co.id})`,
    hooked: sql<number>`(select count(*)::int from contacts c where c.company_id = ${co.id} and c.hook is not null)`,
  }).from(co).where(and(...where)).orderBy(desc(co.updatedAt)).limit(300);
  return (
    <>
      <PageHeader eyebrow="Records" title="Companies" sub={`${rows.length}${rows.length === 300 ? "+" : ""} bedrijven`} />
      <form><input name="q" defaultValue={q} placeholder="Zoek op naam, domein of branche…" className="w-full rounded-xl px-4 py-2.5" /></form>
      <div className="flex flex-wrap gap-2">
        {["", "sourced", "contacted", "engaged", "positive", "vibe_check", "proposal", "won"].map((s) => (
          <Link key={s} href={`/companies?${new URLSearchParams({ ...(q ? { q } : {}), ...(s ? { stage: s } : {}) })}`}
            className={`rounded-full px-3 py-1 text-xs ring-1 ring-inset ${stage === s ? "bg-white/10 text-ink ring-white/20" : "text-muted ring-line hover:text-ink"}`}>{s ? STAGE_LABEL[s] : "Alle"}</Link>))}
      </div>
      <Card pad={false}><div className="px-4 pb-2">
        <Table head={["Bedrijf", "Branche", "FTE", "Plek", "Trigger", "Gebruikt nu", "People", "Fase"]} empty="Nog geen bedrijven. Source een doelgroep uit Apollo."
          rows={rows.map(({ co, people, hooked }) => [
            <Link key="n" href={`/companies/${co.id}`} className="flex items-center gap-3">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-xs font-semibold">{co.name.slice(0, 2).toUpperCase()}</div>
              <div className="min-w-0"><div className="truncate font-medium hover:underline">{co.name}</div><div className="truncate text-xs text-faint">{co.domain}</div></div>
            </Link>,
            <span key="i" className="text-muted">{co.industry ?? "–"}</span>, <span key="f" className="tabular-nums text-muted">{co.employeeCount ?? "–"}</span>,
            <span key="p" className="text-muted">{co.city ?? "–"}</span>,
            co.trigger ? <span key="t" className="line-clamp-2 max-w-[220px] text-xs">{co.triggerType && <Pill tone="accent">{co.triggerType}</Pill>} {co.trigger}</span> : co.aiResearch ? <Pill key="t" tone="neutral">research klaar</Pill> : <span key="t" className="text-faint">–</span>,
            <span key="u" className="line-clamp-2 max-w-[180px] text-xs text-muted">{co.currentSolution ?? "–"}</span>,
            <span key="pp" className="text-xs tabular-nums">{people} <span className="text-faint">({hooked} hook)</span></span>,
            <StageBadge key="s" stage={co.stage} />,
          ])} />
      </div></Card>
    </>
  );
}
