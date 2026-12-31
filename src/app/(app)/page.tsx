import { desc, eq, isNotNull, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, schema } from "@/db";
import { Card, Stat, A, Button, StageBadge, pct, PageHeader, Avatar, ago, STAGE_LABEL, Pill, Notice } from "@/components/ui";
import { Funnel, InlineBar } from "@/components/funnel";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { syncNow } from "./actions";
import Link from "next/link";
import { eventDetail, eventLabel } from "@/lib/timeline";
import { isOpenRequest } from "@/lib/requests";
import { Suspense } from "react";
import { Coach } from "@/components/coach";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const sp = await searchParams;
  const d = db();
  const n = (q: ReturnType<typeof sql>) => sql<number>`(${q})::int`;
  // Alles tegelijk ophalen: één rondje naar de database in plaats van zeven na elkaar
  const [session, [k], stages, variantRows, hot, feed, [todo], inbound] = await Promise.all([
    cookies().then((c) => readSession(c.get(SESSION_COOKIE)?.value)),
    d.select({
      companies: n(sql`select count(*) from companies`),
      people: n(sql`select count(*) from contacts`),
      verified: n(sql`select count(*) from contacts where email_status = 'verified'`),
      hooked: n(sql`select count(*) from contacts where hook is not null`),
      drafts: n(sql`select count(*) from contacts where hook_draft is not null and hook is null`),
      contacted: n(sql`select count(distinct contact_id) from events where type='sent'`),
      replied: n(sql`select count(distinct contact_id) from events where type='replied'`),
      positive: n(sql`select count(distinct contact_id) from events where type='positive_reply'`),
      meetings: n(sql`select count(distinct contact_id) from events where type='meeting_booked'`),
      bounced: n(sql`select count(distinct contact_id) from events where type='bounced'`),
      meetings7: n(sql`select count(distinct contact_id) from events where type='meeting_booked' and occurred_at > now() - interval '7 days'`),
      positive7: n(sql`select count(distinct contact_id) from events where type='positive_reply' and occurred_at > now() - interval '7 days'`),
    }).from(sql`(select 1) x`),
    d.select({ stage: schema.companies.stage, n: sql<number>`count(*)::int` }).from(schema.companies).groupBy(schema.companies.stage),
    d.execute(sql`
    select v.id, v.key, v.name, v.format, c.name as campaign, c.id as campaign_id,
      count(distinct e.id)::int as enrolled,
      count(distinct case when ev.type='positive_reply' then e.id end)::int as positive,
      count(distinct case when ev.type='replied' then e.id end)::int as replied
    from variants v join campaigns c on c.id = v.campaign_id
    left join enrollments e on e.variant_id = v.id
    left join events ev on ev.contact_id = e.contact_id and ev.occurred_at >= e.enrolled_at
    where c.status = 'active' group by v.id, c.id order by (count(distinct case when ev.type='positive_reply' then e.id end)::float / greatest(count(distinct e.id),1)) desc limit 6`),
    d.select({ c: schema.contacts, co: schema.companies }).from(schema.contacts)
      .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id))
      .where(sql`${schema.contacts.stage} in ('positive','vibe_check','engaged')`).orderBy(desc(schema.contacts.updatedAt)).limit(6),
    d.select({ ev: schema.events, c: schema.contacts, co: schema.companies }).from(schema.events)
      .leftJoin(schema.contacts, eq(schema.events.contactId, schema.contacts.id))
      .leftJoin(schema.companies, eq(schema.events.companyId, schema.companies.id))
      .where(sql`${schema.events.type} in ('website_request','vibe_check_report','replied','positive_reply','meeting_booked','clicked','unsubscribed','bounced','note','scan_completed','linkedin_reply','linkedin_connected')`)
      .orderBy(desc(schema.events.occurredAt)).limit(12),
    d.select({
      open: sql<number>`(select count(*)::int from tasks where status = 'open' and due_at <= now() + interval '1 day')`,
      scans7: sql<number>`(select count(*)::int from events where type = 'scan_completed' and occurred_at > now() - interval '7 days')`,
      tierA: sql<number>`(select count(*)::int from companies where tier = 'A' and stage = 'sourced')`,
    }).from(sql`(select 1) x`),
    d.select().from(schema.companies).where(isNotNull(schema.companies.websiteRequest)),
  ]);
  const openRequests = inbound.filter(isOpenRequest).length;
  const user = session?.u ?? "";
  const stageCount = Object.fromEntries(stages.map((s) => [s.stage, s.n]));
  const variants = variantRows.rows as { id: string; key: string; name: string; format: string; campaign: string; campaign_id: string; enrolled: number; positive: number; replied: number }[];
  const maxRate = Math.max(0.0001, ...variants.map((v) => (v.enrolled ? v.positive / v.enrolled : 0)));
  const hour = Number(new Intl.DateTimeFormat("nl-NL", { hour: "numeric", timeZone: "Europe/Amsterdam" }).format(new Date()));
  const greet = hour < 12 ? "Goedemorgen" : hour < 18 ? "Goedemiddag" : "Goedenavond";
  const bounceRate = k.contacted ? k.bounced / k.contacted : 0;

  return (
    <>
      <PageHeader eyebrow={new Date().toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Amsterdam" })}
        title={<>{greet}{user && <>, <span className="vibe-text">{user}</span></>}</>}
        sub={k.meetings7 || k.positive7 ? `Deze week: ${k.positive7} positieve replies en ${k.meetings7} meetings geboekt.` : "Kleine lijst, echte hooks. Dit is je pipeline."}
        right={<form action={syncNow}><Button variant="ghost">↻ Sync met Apollo</Button></form>} />
      {sp.sync === "ok" && <Notice>✓ Gesynchroniseerd met Apollo.</Notice>}
      {sp.sync === "fout" && <Notice tone="bad">Synchroniseren met Apollo lukte niet. Probeer het zo nog eens; blijft het misgaan, kijk dan in Instellingen of APOLLO_KEY klopt.</Notice>}
      <Suspense fallback={<div className="h-24 animate-pulse rounded-2xl bg-white/[0.03]" />}><Coach /></Suspense>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-1"><Stat hero label="Meetings" value={k.meetings} sub={`${pct(k.meetings, k.contacted)} van benaderd`} /></div>
        <Stat label="Positieve replies" value={k.positive} sub={`${pct(k.positive, k.contacted)} van benaderd`} />
        <Stat label="Reply rate" value={pct(k.replied, k.contacted)} sub={`${k.replied} van ${k.contacted}`} />
        <Stat label="Benaderd" value={k.contacted} sub={`${k.people} people · ${k.companies} companies`} />
        <Stat label="Bounce" value={<span className={bounceRate > 0.02 ? "text-bad" : ""}>{pct(k.bounced, k.contacted)}</span>}
          sub={bounceRate > 0.02 ? "⚠️ Boven 2%: pauzeer en check data" : "✓ Onder 2%"} />
      </div>

      <div className="flex flex-wrap gap-3">
        <Link href="/vibe-checks" className={`flex flex-1 items-center gap-3 rounded-2xl border bg-panel px-4 py-3 text-sm hover:border-white/20 ${openRequests ? "border-violet-400/50" : "border-line"}`}><span className="text-2xl font-semibold tabular-nums">{openRequests}</span><span className="text-muted">open <b className="text-ink">aanvragen</b> via de website</span><span className="ml-auto text-faint">→</span></Link>
        <Link href="/today" className="flex flex-1 items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-sm hover:border-white/20"><span className="text-2xl font-semibold tabular-nums">{todo.open}</span><span className="text-muted">acties op <b className="text-ink">Vandaag</b> (LinkedIn, opvolgen)</span><span className="ml-auto text-faint">→</span></Link>
        <Link href="/companies?label=scan%3Agedaan" className="flex flex-1 items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-sm hover:border-white/20"><span className="text-2xl font-semibold tabular-nums">{todo.scans7}</span><span className="text-muted">zelfscans deze week</span><span className="ml-auto text-faint">→</span></Link>
        <Link href="/companies?tier=A" className="flex flex-1 items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-sm hover:border-white/20"><span className="text-2xl font-semibold tabular-nums">{todo.tierA}</span><span className="text-muted">tier-A bedrijven nog niet benaderd</span><span className="ml-auto text-faint">→</span></Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card title="Funnel" right={<span className="text-xs text-faint">alle campagnes</span>}>
          <Funnel steps={[
            { label: "Gesourcet", value: k.people },
            { label: "Geverifieerd", value: k.verified, hint: "e-mail status verified" },
            { label: "Hook klaar", value: k.hooked, hint: "door mens goedgekeurd" },
            { label: "Benaderd", value: k.contacted },
            { label: "Reply", value: k.replied },
            { label: "Positief", value: k.positive },
            { label: "Meeting", value: k.meetings },
          ]} />
        </Card>
        <div className="space-y-6">
          <Link href="/research" className="vibe-ring block rounded-2xl bg-gradient-to-br from-violet-600/20 via-fuchsia-600/10 to-transparent p-5 transition hover:brightness-110">
            <div className="text-[11px] font-medium uppercase tracking-wider text-faint">Research-wachtrij</div>
            <div className="mt-2 flex items-end gap-6">
              <div><div className="text-3xl font-semibold tabular-nums">{Math.max(0, k.verified - k.hooked)}</div><div className="text-xs text-muted">zonder hook</div></div>
              <div><div className="text-3xl font-semibold tabular-nums">{k.drafts}</div><div className="text-xs text-muted">AI-concepten te keuren</div></div>
              <div className="ml-auto text-sm text-ink">Open →</div>
            </div>
          </Link>
          <Card title="Pipeline (companies)">
            <div className="grid grid-cols-3 gap-2">
              {(["contacted", "engaged", "positive", "vibe_check", "proposal", "won"] as const).map((s) => (
                <Link key={s} href={`/companies?stage=${s}`} className="rounded-xl border border-line bg-white/[0.02] p-3 transition hover:bg-white/[0.05]">
                  <div className="text-xl font-semibold tabular-nums">{stageCount[s] ?? 0}</div>
                  <div className="text-[11px] text-muted">{STAGE_LABEL[s]}</div>
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Hete leads" right={<A href="/people?stage=positive" className="text-xs">Alles</A>}>
          {hot.length === 0 ? <p className="py-6 text-center text-sm text-faint">Nog geen hete leads. Die komen.</p> : (
            <ul className="space-y-3">{hot.map(({ c, co }) => (
              <li key={c.id}><Link href={`/people/${c.id}`} className="flex items-center gap-3 rounded-xl p-1.5 transition hover:bg-white/[0.03]">
                <Avatar name={`${c.firstName ?? ""} ${c.lastName ?? ""}`} src={(c.apolloData as { photo?: string } | null)?.photo} />
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{c.firstName} {c.lastName}</div><div className="truncate text-xs text-muted">{[c.title, co?.name].filter(Boolean).join(" · ")}</div></div>
                <StageBadge stage={c.stage} />
              </Link></li>))}</ul>)}
        </Card>
        <Card title="Varianten: positieve replies" right={<A href="/campaigns" className="text-xs">Campagnes</A>}>
          {variants.length === 0 ? <p className="py-6 text-center text-sm text-faint">Nog geen actieve campagne met varianten.</p> : (
            <ul className="space-y-3">{variants.map((v) => (
              <li key={v.id}><Link href={`/campaigns/${v.campaign_id}`} className="block rounded-lg p-1 hover:bg-white/[0.03]">
                <div className="mb-1 flex items-center gap-2 text-sm"><Pill tone="accent">{v.key}</Pill><span className="truncate">{v.name}</span></div>
                <InlineBar value={v.enrolled ? v.positive / v.enrolled : 0} max={maxRate} label={`${pct(v.positive, v.enrolled)} · n=${v.enrolled}`} />
              </Link></li>))}</ul>)}
          <p className="mt-4 text-[11px] text-faint">Pas na ±150 per variant betekenisvol.</p>
        </Card>
        <Card title="Activiteit">
          {feed.length === 0 ? <p className="py-6 text-center text-sm text-faint">Nog stil. Tijd om te mailen.</p> : (
            <ol className="relative space-y-3 before:absolute before:bottom-1 before:left-[11px] before:top-1 before:w-px before:bg-line">
              {feed.map(({ ev, c, co }) => {
                const [label, icon] = eventLabel(ev.type);
                return (
                  <li key={ev.id} className="relative flex gap-3 pl-0">
                    <span className="z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line bg-panel2 text-[11px]">{icon}</span>
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="truncate"><span className="text-muted">{label}</span> {c && <A href={`/people/${c.id}`}>{c.firstName} {c.lastName}</A>} <span className="text-faint">{co?.name}</span></div>
                      {["website_request", "vibe_check_report"].includes(ev.type) && <div className="truncate text-xs text-faint">{eventDetail(ev.type, ev.payload)}</div>}
                    </div>
                    <span className="shrink-0 text-xs text-faint">{ago(ev.occurredAt)}</span>
                  </li>);
              })}
            </ol>)}
        </Card>
      </div>
    </>
  );
}
