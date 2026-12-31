import { and, desc, eq, ilike, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { Card, Table, StageBadge, PageHeader, Avatar, Pill, ago, STAGE_LABEL } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function People({ searchParams }: PageProps<"/people">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  // Alleen bekende waarden: een onbekende fase in de URL gaf eerst een databasefout.
  const stage = typeof sp.stage === "string" && (schema.stageEnum.enumValues as readonly string[]).includes(sp.stage) ? sp.stage : "";
  const hook = sp.hook === "yes" || sp.hook === "no" ? sp.hook : "";
  const { contacts: c, companies: co } = schema;
  const where: (SQL | undefined)[] = [
    q ? or(ilike(co.name, `%${q}%`), ilike(c.email, `%${q}%`), ilike(c.lastName, `%${q}%`), ilike(c.firstName, `%${q}%`), ilike(c.title, `%${q}%`)) : undefined,
    stage ? sql`${c.stage} = ${stage}` : undefined,
    hook === "yes" ? isNotNull(c.hook) : hook === "no" ? isNull(c.hook) : undefined,
  ];
  const rows = await db().select({ c, co }).from(c).leftJoin(co, eq(c.companyId, co.id)).where(and(...where)).orderBy(desc(c.updatedAt)).limit(300);
  // Filters combineren: een fase kiezen houdt "zonder hook" vast en andersom.
  const qs = (extra: Record<string, string>) => `/people?${new URLSearchParams(Object.fromEntries(Object.entries({ q, stage, hook, ...extra }).filter(([, v]) => v)))}`;
  const chip = (label: string, params: Record<string, string>, active: boolean) => (
    <Link key={label} href={params.all ? qs({ stage: "", hook: "" }) : qs(active ? Object.fromEntries(Object.keys(params).map((k) => [k, ""])) : params)}
      className={`rounded-full px-3 py-1 text-xs ring-1 ring-inset transition ${active ? "bg-white/10 text-ink ring-white/20" : "text-muted ring-line hover:text-ink"}`}>{label}</Link>
  );
  return (
    <>
      <PageHeader eyebrow="Records" title="People" sub={`${rows.length}${rows.length === 300 ? "+" : ""} personen`} />
      <form className="flex gap-2"><input name="q" defaultValue={q} placeholder="Zoek op naam, functie, bedrijf of e-mail…" className="w-full rounded-xl px-4 py-2.5" />{stage && <input type="hidden" name="stage" value={stage} />}{hook && <input type="hidden" name="hook" value={hook} />}</form>
      <div className="flex flex-wrap gap-2">
        {chip("Alle", { all: "1" }, !stage && !hook)}
        {chip("Zonder hook", { hook: "no" }, hook === "no")}
        {chip("Hook klaar", { hook: "yes" }, hook === "yes")}
        {(["contacted", "engaged", "positive", "vibe_check", "do_not_contact"] as const).map((s) => chip(STAGE_LABEL[s], { stage: s }, stage === s))}
      </div>
      <Card pad={false}><div className="px-4 pb-2">
        <Table head={["Naam", "Bedrijf", "Plek", "E-mail", "Hook", "Fase", ""]} empty="Geen personen gevonden. Source eerst een doelgroep."
          rows={rows.map(({ c, co }) => [
            <Link key="n" href={`/people/${c.id}`} className="flex items-center gap-3">
              <Avatar name={`${c.firstName ?? ""} ${c.lastName ?? ""}`} src={(c.apolloData as { photo?: string } | null)?.photo} size={8} />
              <div className="min-w-0"><div className="truncate font-medium hover:underline">{c.firstName} {c.lastName}</div><div className="truncate text-xs text-muted">{c.title}</div></div>
            </Link>,
            co ? <Link key="c" href={`/companies/${co.id}`} className="text-muted hover:text-ink">{co.name}</Link> : "–",
            <span key="p" className="text-muted">{[c.city, c.country].filter(Boolean).join(", ") || "–"}</span>,
            <span key="e" className="text-xs">{c.email ?? "–"} {c.emailStatus && <Pill tone={c.emailStatus === "verified" ? "good" : "warn"}>{c.emailStatus}</Pill>}</span>,
            c.hook ? <Pill key="h" tone="good">✓ klaar</Pill> : c.hookDraft ? <Pill key="h" tone="accent">concept</Pill> : <Pill key="h">–</Pill>,
            <StageBadge key="s" stage={c.stage} />,
            <span key="t" className="text-xs text-faint">{ago(c.updatedAt)}</span>,
          ])} />
      </div></Card>
    </>
  );
}
