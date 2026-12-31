import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { Card, Button, PageHeader, Pill, Avatar } from "@/components/ui";
import { FORMATS } from "@/lib/playbook";
import { approveHookAction, draftHookAction } from "../actions";

export const dynamic = "force-dynamic";
/** Acties op deze pagina roepen Claude, Apollo of Securitycheck aan: ruim de tijd geven. */
export const maxDuration = 120;

/** Wachtrij: geverifieerde mensen zonder goedgekeurde hook. AI-concepten eerst, dan de rest. */
export default async function Research() {
  const { contacts: c, companies: co } = schema;
  const rows = await db().select({ c, co }).from(c).innerJoin(co, eq(c.companyId, co.id))
    .where(and(isNull(c.hook), isNotNull(c.email), eq(c.emailStatus, "verified"), sql`${c.stage} = 'sourced'`))
    .orderBy(sql`${c.hookDraft} is null`, sql`${co.trigger} is null`, asc(co.name)).limit(40);
  return (
    <>
      <PageHeader eyebrow="Outreach" title="Research-wachtrij" sub="Eén echte hook per persoon. Claude mag een concept schrijven binnen de regels; jij keurt goed." />
      <div className="grid gap-4">
        {rows.length === 0 && <Card><p className="py-8 text-center text-sm text-faint">Leeg. Alle geverifieerde mensen hebben een hook, of er is nog niets gesourcet.</p></Card>}
        {rows.map(({ c, co }) => (
          <Card key={c.id}>
            <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
              <div className="space-y-3">
                <Link href={`/people/${c.id}`} className="flex items-center gap-3">
                  <Avatar name={`${c.firstName ?? ""} ${c.lastName ?? ""}`} src={(c.apolloData as { photo?: string } | null)?.photo} />
                  <div className="min-w-0"><div className="truncate font-medium hover:underline">{c.firstName} {c.lastName}</div><div className="truncate text-xs text-muted">{c.title}</div></div>
                </Link>
                <div className="text-xs text-muted"><Link href={`/companies/${co.id}`} className="text-ink hover:underline">{co.name}</Link> · {c.city ?? co.city ?? "?"}</div>
                <div className="space-y-1 text-xs">
                  <div><span className="text-faint">Trigger:</span> {co.trigger ? <span className="text-ink">{co.trigger}</span> : <Link href={`/companies/${co.id}`} className="text-warn hover:underline">nog invullen →</Link>}</div>
                  <div><span className="text-faint">Gebruikt nu:</span> {co.currentSolution ?? <span className="text-faint">–</span>}</div>
                </div>
              </div>
              <div className="space-y-3">
                {c.hookDraft && (
                  <div className="rounded-xl bg-violet-500/[0.06] p-3 text-sm ring-1 ring-inset ring-violet-400/20">
                    <div className="mb-1 flex items-center gap-2 text-xs"><Pill tone="accent">✨ {FORMATS[c.hookDraft.format as keyof typeof FORMATS]?.name ?? c.hookDraft.format}</Pill>
                      {c.hookDraft.issues.some((i) => i.startsWith("⛔")) ? <Pill tone="bad">regels geschonden</Pill> : <Pill tone="good">binnen de regels</Pill>}</div>
                    <p className="whitespace-pre-wrap leading-relaxed">{c.hookDraft.email}</p>
                    {c.hookDraft.issues.length > 0 && <ul className="mt-1 text-xs text-muted">{c.hookDraft.issues.map((i, n) => <li key={n}>{i}</li>)}</ul>}
                  </div>)}
                <form action={approveHookAction} className="flex flex-col gap-2 md:flex-row">
                  <input type="hidden" name="contactId" value={c.id} />
                  <textarea name="hook" rows={2} defaultValue={c.hookDraft?.hook ?? ""} placeholder={`${c.firstName ?? "Naam"}, …`} className="flex-1 rounded-lg px-3 py-2 text-sm" />
                  <div className="flex gap-2 md:flex-col"><Button variant="vibe">✓ Goedkeuren</Button></div>
                </form>
                <form action={draftHookAction} className="flex items-center gap-2">
                  <input type="hidden" name="contactId" value={c.id} />
                  <Button variant="ghost">✨ {c.hookDraft ? "Nieuw concept" : "Concept met AI"}</Button>
                </form>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
