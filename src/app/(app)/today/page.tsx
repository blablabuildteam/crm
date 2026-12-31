import { endOfAmsterdamDay } from "@/lib/schedule";
import { safeUrl } from "@/lib/domain";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { Card, PageHeader, Pill, Avatar, Stat } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";
import { CHANNELS } from "@/lib/services/tasks";
import { ROLE_LABEL } from "@/lib/roles";
import { completeTaskAction } from "../actions";
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";

const GROUPS: { kind: string; title: string; tip: string; outcomes: [string, string][] }[] = [
  { kind: "followup", title: "Opvolgen (heet)", tip: "Zelfscans en andere warme signalen. Eerst doen.", outcomes: [["done", "✓ Gedaan"], ["skipped", "Overslaan"]] },
  { kind: "linkedin_dm", title: "LinkedIn-berichten", tip: "Kort, geen pitch, één vraag. Een spraakbericht van 30 sec werkt vaak nog beter.", outcomes: [["done", "✓ Verstuurd"], ["replied", "💬 Reageerde"], ["skipped", "Overslaan"]] },
  { kind: "linkedin_connect", title: "Connectieverzoeken", tip: "Max ±20 per dag per profiel. Zonder notitie of met één zin.", outcomes: [["done", "✓ Verstuurd"], ["connected", "🤝 Al geconnect"], ["no_profile", "Geen profiel"], ["skipped", "Overslaan"]] },
  { kind: "linkedin_visit", title: "Profiel bekijken + volgen", tip: "Zo ziet de prospect je naam al vóór de eerste mail. Like/reageer als er een recente post is.", outcomes: [["done", "✓ Gedaan"], ["no_profile", "Geen profiel"]] },
  { kind: "call", title: "Bellen", tip: "", outcomes: [["done", "✓ Gebeld"], ["replied", "💬 Gesprek"], ["skipped", "Overslaan"]] },
];

export default async function Today({ searchParams }: PageProps<"/today">) {
  const d = db();
  const [sp, session] = await Promise.all([searchParams, cookies().then((j) => readSession(j.get(SESSION_COOKIE)?.value))]);
  const me = session?.u?.toLowerCase() ?? "";
  const all = sp.wie === "iedereen";
  const endOfDay = endOfAmsterdamDay();
  // Eigenaar van een taak = eigenaar van de mailbox waaruit die persoon gemaild wordt (taken zonder mailbox: voor iedereen)
  const owners = await d.select({ owner: schema.mailboxes.owner }).from(schema.mailboxes).where(eq(schema.mailboxes.active, true));
  const knownOwner = owners.some((o) => o.owner?.toLowerCase() === me);
  const allRows = await d.select({ t: schema.tasks, c: schema.contacts, co: schema.companies, owner: schema.mailboxes.owner }).from(schema.tasks)
    .leftJoin(schema.enrollments, eq(schema.enrollments.id, schema.tasks.enrollmentId))
    .leftJoin(schema.mailboxes, eq(schema.mailboxes.id, schema.enrollments.mailboxId))
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.tasks.contactId))
    .leftJoin(schema.companies, eq(schema.companies.id, sql`coalesce(${schema.tasks.companyId}, ${schema.contacts.companyId})`))
    .where(and(eq(schema.tasks.status, "open"), lte(schema.tasks.dueAt, endOfDay))).orderBy(asc(schema.tasks.dueAt));
  const filtered = !all && knownOwner;
  const rows = filtered ? allRows.filter((r) => !r.owner || r.owner.toLowerCase() === me) : allRows;
  const [{ doneToday, connectsToday, later }] = await d.select({
    doneToday: sql<number>`count(*) filter (where status = 'done' and done_at::date = current_date)::int`,
    connectsToday: sql<number>`count(*) filter (where status = 'done' and kind = 'linkedin_connect' and done_at::date = current_date)::int`,
    later: sql<number>`count(*) filter (where status = 'open' and due_at > ${endOfDay})::int`,
  }).from(schema.tasks);

  return (
    <>
      <PageHeader eyebrow="Outreach" title="Vandaag" sub="Handmatige stappen uit de reeksen: LinkedIn, bellen en warme opvolging. Afronden = de reeks gaat verder."
        right={owners.length > 1 ? <div className="flex gap-1 text-xs">
          <Link href="/today" className={`rounded-lg px-3 py-1.5 ${!all ? "bg-white/[0.08] text-ink" : "text-muted"}`}>Mijn taken</Link>
          <Link href="/today?wie=iedereen" className={`rounded-lg px-3 py-1.5 ${all ? "bg-white/[0.08] text-ink" : "text-muted"}`}>Iedereen ({allRows.length})</Link>
        </div> : null} />
      {!all && owners.length > 1 && !knownOwner && <p className="text-xs text-faint">Je loginnaam ({me || "onbekend"}) is van geen enkele mailbox de eigenaar, dus je ziet alle taken. Stel de eigenaar in bij Instellingen → Gmail.</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat hero label="Te doen" value={rows.length} />
        <Stat label="Vandaag gedaan" value={doneToday} />
        <Stat label="Connects vandaag" value={`${connectsToday}/20`} sub="houd het menselijk" />
        <Stat label="Later ingepland" value={later} />
      </div>
      {rows.length === 0 && <Card><p className="text-sm text-muted">Niks te doen. LinkedIn-stappen verschijnen hier zodra een reeks bij die stap is (het CRM checkt elk kwartier).</p></Card>}
      {GROUPS.map((g) => {
        const items = rows.filter((r) => r.t.kind === g.kind);
        if (!items.length) return null;
        return (
          <Card key={g.kind} title={<span className="flex items-center gap-2">{g.title} <Pill tone="accent">{items.length}</Pill></span>} right={<span className="hidden text-xs text-faint md:block">{g.tip}</span>}>
            <ul className="divide-y divide-line">{items.map(({ t, c, co, owner }) => {
              const name = c ? [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email : co?.name;
              const li = c?.linkedinUrl ?? (name ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${name} ${co?.name ?? ""}`)}` : null);
              return (
                <li key={t.id} className="grid gap-3 py-4 md:grid-cols-[260px_1fr_auto]">
                  <div className="flex items-start gap-3">
                    <Avatar name={name ?? "?"} src={(c?.apolloData as { photo?: string } | null)?.photo} size={9} />
                    <div className="min-w-0">
                      {c ? <Link href={`/people/${c.id}`} className="font-medium hover:underline">{name}</Link> : <span className="font-medium">{name}</span>}
                      <div className="truncate text-xs text-muted">{c?.title}{co && <> · <Link href={`/companies/${co.id}`} className="hover:underline">{co.name}</Link></>}</div>
                      <div className="mt-1 flex flex-wrap gap-1">{co?.tier && <Pill tone={co.tier === "A" ? "good" : "neutral"}>tier {co.tier}</Pill>}{c?.role && c.role !== "other" && <Pill tone="accent">{ROLE_LABEL[c.role]}</Pill>}{c?.linkedinStatus && <Pill>{c.linkedinStatus}</Pill>}{t.stepNo && <Pill>stap {t.stepNo}</Pill>}{all && owner && <Pill tone="accent">voor {owner}</Pill>}</div>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="mb-1 text-xs text-faint">{t.title ?? CHANNELS[t.kind]?.label}</div>
                    {t.body ? <p className="whitespace-pre-wrap rounded-xl bg-white/[0.03] p-3 text-sm leading-relaxed ring-1 ring-inset ring-line">{t.body}</p> : <p className="text-sm text-faint">Geen tekst nodig.</p>}
                  </div>
                  <div className="flex flex-wrap items-start gap-2 md:w-48 md:flex-col md:items-stretch">
                    {li && t.kind.startsWith("linkedin") && <a href={safeUrl(li) ?? undefined} target="_blank" rel="noopener noreferrer" className="vibe-bg rounded-lg px-3 py-1.5 text-center text-xs font-semibold text-white">{c?.linkedinUrl ? "Open LinkedIn ↗" : "Zoek op LinkedIn ↗"}</a>}
                    {t.body && <CopyButton text={t.body} />}
                    {g.outcomes.map(([o, label]) => (
                      <form key={o} action={completeTaskAction}><input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="outcome" value={o} />
                        <button className={`w-full rounded-lg px-3 py-1.5 text-xs ring-1 ring-inset ${o === "done" ? "bg-emerald-400/10 text-emerald-200 ring-emerald-400/30" : o === "replied" || o === "connected" ? "bg-violet-400/10 text-violet-200 ring-violet-400/30" : "text-muted ring-line hover:text-ink"}`}>{label}</button></form>))}
                  </div>
                </li>);
            })}</ul>
          </Card>);
      })}
      <p className="text-xs text-faint">Reageerde iemand op LinkedIn? Klik op &ldquo;Reageerde&rdquo; (de reeks stopt) en plak de reply op de persoonspagina: Claude labelt hem en positief gaat naar Slack.</p>
    </>
  );
}
