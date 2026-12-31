import { and, desc, ilike, or, sql, type SQL } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { Card, Table, StageBadge, PageHeader, Pill, STAGE_LABEL } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Companies({ searchParams }: PageProps<"/companies">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const stage = typeof sp.stage === "string" && (schema.stageEnum.enumValues as readonly string[]).includes(sp.stage) ? sp.stage : "";
  const tier = sp.tier === "A" || sp.tier === "B" || sp.tier === "C" ? sp.tier : "";
  const label = typeof sp.label === "string" ? sp.label : "";
  const co = schema.companies;
  const where: (SQL | undefined)[] = [
    q ? or(ilike(co.name, `%${q}%`), ilike(co.domain, `%${q}%`), ilike(co.industry, `%${q}%`)) : undefined,
    stage ? sql`${co.stage} = ${stage}` : undefined,
    tier ? sql`${co.tier} = ${tier}` : undefined,
    label ? sql`${label} = any(${co.labels})` : undefined,
  ];
  const topLabels = await db().select({ l: sql<string>`l`, n: sql<number>`count(*)::int` }).from(sql`companies, unnest(companies.labels) l`).groupBy(sql`l`).orderBy(sql`2 desc`).limit(18);
  const qs = (extra: Record<string, string>) => `/companies?${new URLSearchParams(Object.fromEntries(Object.entries({ q, stage, tier, label, ...extra }).filter(([, v]) => v)))}`;
  const rows = await db().select({
    co,
    people: sql<number>`(select count(*)::int from contacts c where c.company_id = ${co.id})`,
    hooked: sql<number>`(select count(*)::int from contacts c where c.company_id = ${co.id} and c.hook is not null)`,
  }).from(co).where(and(...where)).orderBy(desc(co.updatedAt)).limit(300);
  return (
    <>
      <PageHeader eyebrow="Records" title="Companies" sub={`${rows.length}${rows.length === 300 ? "+" : ""} bedrijven`} />
      <form><input name="q" defaultValue={q} placeholder="Zoek op naam, domein of branche…" className="w-full rounded-xl px-4 py-2.5" />
        {Object.entries({ stage, tier, label }).filter(([, v]) => v).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</form>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-faint">Tier</span>
        {["", "A", "B", "C"].map((t) => <Link key={t} href={qs({ tier: t })} className={`rounded-full px-3 py-1 text-xs ring-1 ring-inset ${tier === t ? "bg-white/10 text-ink ring-white/20" : "text-muted ring-line hover:text-ink"}`}>{t || "Alle"}</Link>)}
        <span className="ml-3 text-xs text-faint">Label</span>
        {label && <Link href={qs({ label: "" })} className="rounded-full bg-violet-500/20 px-3 py-1 text-xs text-violet-200">{label} ×</Link>}
        {topLabels.filter((x) => x.l !== label).map((x) => <Link key={x.l} href={qs({ label: x.l })} className="rounded-full px-2.5 py-1 text-xs text-muted ring-1 ring-inset ring-line hover:text-ink">{x.l} <span className="text-faint">{x.n}</span></Link>)}
      </div>
      <div className="flex flex-wrap gap-2">
        {["", "sourced", "contacted", "engaged", "positive", "vibe_check", "proposal", "won"].map((s) => (
          <Link key={s} href={qs({ stage: s })}
            className={`rounded-full px-3 py-1 text-xs ring-1 ring-inset ${stage === s ? "bg-white/10 text-ink ring-white/20" : "text-muted ring-line hover:text-ink"}`}>{s ? STAGE_LABEL[s] : "Alle"}</Link>))}
      </div>
      <Card pad={false}><div className="px-4 pb-2">
        <Table head={["Bedrijf", "Tier", "Labels", "FTE", "Trigger", "People", "Fase"]} empty="Nog geen bedrijven. Source een doelgroep uit Apollo."
          rows={rows.map(({ co, people, hooked }) => [
            <Link key="n" href={`/companies/${co.id}`} className="flex items-center gap-3">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-xs font-semibold">{co.name.slice(0, 2).toUpperCase()}</div>
              <div className="min-w-0"><div className="truncate font-medium hover:underline">{co.name}</div><div className="truncate text-xs text-faint">{co.domain}</div></div>
            </Link>,
            co.tier ? <Pill key="ti" tone={co.tier === "A" ? "good" : co.tier === "B" ? "accent" : "neutral"}>{co.tier}</Pill> : <span key="ti" className="text-faint">–</span>,
            <div key="l" className="flex max-w-[260px] flex-wrap gap-1">{co.labels.slice(0, 5).map((l) => <span key={l} className={`rounded-md px-1.5 py-0.5 text-[11px] ring-1 ring-inset ${l === "mail:spoofbaar" ? "text-amber-200 ring-amber-400/30" : "text-muted ring-line"}`}>{l}</span>)}{co.labels.length > 5 && <span className="text-[11px] text-faint">+{co.labels.length - 5}</span>}</div>,
            <span key="f" className="tabular-nums text-muted">{co.employeeCount ?? "–"}</span>,
            co.trigger ? <span key="t" className="line-clamp-2 max-w-[220px] text-xs">{co.triggerType && <Pill tone="accent">{co.triggerType}</Pill>} {co.trigger}</span> : co.aiResearch ? <Pill key="t" tone="neutral">research klaar</Pill> : <span key="t" className="text-faint">–</span>,
            <span key="pp" className="text-xs tabular-nums">{people} <span className="text-faint">({hooked} hook)</span></span>,
            <StageBadge key="s" stage={co.stage} />,
          ])} />
      </div></Card>
    </>
  );
}
