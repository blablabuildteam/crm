import { safeUrl } from "@/lib/domain";
import { isUuid } from "@/lib/ids";
import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, Button, StageBadge, PageHeader, Avatar, KV, Pill, ago, STAGE_LABEL } from "@/components/ui";
import { FORMATS } from "@/lib/playbook";
import { classifyPastedReply, addNote, setStage, draftHookAction, approveHookAction, savePersonNotes, setLinkedinStatus, addTaskAction, completeTaskAction } from "../../actions";
import { scanLink } from "@/lib/vars";
import { eventDetail, eventLabel } from "@/lib/timeline";
import { ROLE_LABEL } from "@/lib/roles";
import { CHANNELS } from "@/lib/services/tasks";

export const dynamic = "force-dynamic";
/** Acties op deze pagina roepen Claude, Apollo of Securitycheck aan: ruim de tijd geven. */
export const maxDuration = 120;

type ApolloData = { headline?: string; departments?: string[]; photo?: string; twitter?: string; history?: { organization_name?: string; title?: string; start_date?: string; current?: boolean }[] };

export default async function Person({ params }: PageProps<"/people/[id]">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const d = db();
  const [[row], timeline, enr, convo, openTasks] = await Promise.all([d.select({ c: schema.contacts, co: schema.companies }).from(schema.contacts)
    .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id)).where(eq(schema.contacts.id, id)),
    d.select({ ev: schema.events, cls: schema.replyClassifications }).from(schema.events)
    .leftJoin(schema.replyClassifications, eq(schema.replyClassifications.eventId, schema.events.id))
    .where(eq(schema.events.contactId, id)).orderBy(desc(schema.events.occurredAt)),
  d.select({ e: schema.enrollments, v: schema.variants, camp: schema.campaigns }).from(schema.enrollments)
    .innerJoin(schema.variants, eq(schema.enrollments.variantId, schema.variants.id))
    .innerJoin(schema.campaigns, eq(schema.enrollments.campaignId, schema.campaigns.id)).where(eq(schema.enrollments.contactId, id)),
  d.select().from(schema.messages).where(eq(schema.messages.contactId, id)).orderBy(schema.messages.at),
  d.select().from(schema.tasks).where(eq(schema.tasks.contactId, id)).orderBy(desc(schema.tasks.dueAt)),
  ]);
  if (!row) notFound();
  const { c, co } = row;
  const ad = (c.apolloData ?? {}) as ApolloData;
  const name = `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim() || c.email || "Onbekend";
  const draft = c.hookDraft;

  return (
    <>
      <div className="flex flex-wrap items-center gap-5">
        <Avatar name={name} src={ad.photo} size={16} />
        <div className="min-w-0 flex-1">
          <PageHeader eyebrow="Person" title={<span className="flex items-center gap-3">{name} <StageBadge stage={c.stage} /></span>}
            sub={<>{c.role && c.role !== "other" && <><Pill tone="accent">{ROLE_LABEL[c.role]}</Pill> </>}{c.title}{co && <> · <Link href={`/companies/${co.id}`} className="text-ink hover:underline">{co.name}</Link></>}{c.city && <> · {c.city}</>}</>} />
        </div>
        <form action={setStage} className="flex items-center gap-2">
          <input type="hidden" name="contactId" value={id} />
          <select name="stage" defaultValue={c.stage} className="rounded-lg px-3 py-2 text-sm">{schema.stageEnum.enumValues.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select>
          <Button variant="ghost">Zet fase</Button>
        </form>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-6">
          {/* HOOK */}
          <Card title={<span className="flex items-center gap-2">Hook <span className="text-xs font-normal text-faint">→ {"{{vibe_hook}}"} in Apollo</span></span>}
            right={c.hook ? <Pill tone="good">✓ goedgekeurd door {c.hookBy}{c.hookAt && ` · ${ago(c.hookAt)}`}</Pill> : <Pill tone="warn">nog geen hook</Pill>}>
            {c.hook && <blockquote className="mb-4 rounded-xl border-l-2 border-accent bg-white/[0.03] px-4 py-3 text-[15px] leading-relaxed">{c.hook}</blockquote>}

            {draft && !c.hook && (
              <div className="vibe-ring mb-4 rounded-xl bg-violet-500/[0.06] p-4">
                <div className="mb-2 flex items-center justify-between text-xs"><span className="font-medium text-violet-300">✨ AI-concept · {FORMATS[draft.format as keyof typeof FORMATS]?.name ?? draft.format}</span><span className="text-faint">{ago(new Date(draft.at))}</span></div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{draft.email}</p>
                {draft.facts_used?.length > 0 && <p className="mt-3 text-xs text-muted"><b className="text-faint">Feiten gebruikt:</b> {draft.facts_used.join(" · ")}</p>}
                {draft.issues?.length > 0 && <ul className="mt-2 space-y-0.5 text-xs">{draft.issues.map((i, n) => <li key={n} className="text-muted">{i}</li>)}</ul>}
              </div>
            )}

            <form action={approveHookAction} className="space-y-2">
              <input type="hidden" name="contactId" value={id} />
              <textarea name="hook" rows={3} defaultValue={c.hook ?? draft?.hook ?? ""} placeholder={`${c.firstName ?? "Naam"}, zijn jullie nog bezig met … in ${c.city ?? co?.city ?? "…"}?`}
                className="w-full rounded-lg px-3 py-2 text-sm leading-relaxed" />
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="vibe">{c.hook ? "Hook bijwerken" : "✓ Keur hook goed"}</Button>
                <span className="text-xs text-faint">Echt en checkbaar: naam, project, plek. Lees het hardop.</span>
              </div>
            </form>
            <form action={draftHookAction} className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <input type="hidden" name="contactId" value={id} />
              <select name="format" defaultValue={draft?.format ?? ""} className="rounded-lg px-3 py-1.5 text-xs">
                <option value="">Format: laat Claude kiezen</option>
                {Object.entries(FORMATS).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
              </select>
              <Button variant="ghost">✨ {draft ? "Nieuw concept" : "Schrijf concept met AI"}</Button>
              {!co?.trigger && !co?.currentSolution && <span className="text-xs text-warn">Tip: vul eerst trigger / huidige oplossing op het bedrijf in.</span>}
            </form>
          </Card>

          {convo.length > 0 && (
            <Card title="Gesprek" right={<span className="text-xs text-faint">via Gmail</span>}>
              <ol className="space-y-3">{convo.map((m) => (
                <li key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.direction === "out" ? "ml-auto bg-violet-500/15 ring-1 ring-inset ring-violet-400/20" : "bg-white/[0.04] ring-1 ring-inset ring-line"}`}>
                  <div className="mb-1 flex items-center justify-between gap-4 text-[11px] text-faint">
                    <span>{m.direction === "out" ? `Wij${m.stepNo ? ` · stap ${m.stepNo}` : ""}` : m.fromEmail}</span>
                    <span>{m.at.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short" })}</span></div>
                  {m.stepNo === 1 && m.subject && <div className="mb-1 text-xs font-medium text-muted">{m.subject}</div>}
                  <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                </li>))}</ol>
            </Card>)}

          <Card title="Tijdlijn">
            {timeline.length === 0 ? <p className="py-6 text-center text-sm text-faint">Nog geen activiteit.</p> : (
              <ol className="space-y-4">{timeline.map(({ ev, cls }) => (
                <li key={ev.id} className="flex gap-3">
                  <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent/70" />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="flex items-center gap-2"><span className="font-medium">{eventLabel(ev.type)[0]}</span><span className="text-xs text-faint">{ev.source} · {ev.occurredAt.toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short" })}</span></div>
                    {cls && <div className="mt-1 text-xs"><Pill tone={cls.label === "positive" ? "good" : cls.label === "not_interested" || cls.label === "unsubscribe" ? "bad" : "neutral"}>{cls.label}</Pill> <span className="text-muted">{cls.summary} → {cls.suggestedNextStep}</span></div>}
                    {!["replied", "note", "sent"].includes(ev.type) && eventDetail(ev.type, ev.payload) && <div className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted">{eventDetail(ev.type, ev.payload)}</div>}
                    {["replied", "note", "sent"].includes(ev.type) && typeof ev.payload?.subject === "string" && <div className="text-xs text-muted">{ev.payload.subject}</div>}
                    {["replied", "note", "sent"].includes(ev.type) && typeof ev.payload?.text === "string" && <div className="mt-1 whitespace-pre-wrap rounded-lg bg-white/[0.03] p-2 text-xs text-muted">{ev.payload.text.slice(0, 800)}</div>}
                  </div>
                </li>))}</ol>)}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Apollo">
            <KV items={[
              ["E-mail", c.email && <span>{c.email} {c.emailStatus && <Pill tone={c.emailStatus === "verified" ? "good" : "warn"}>{c.emailStatus}</Pill>}</span>],
              ["Telefoon", c.phone], ["Headline", ad.headline], ["Seniority", c.seniority],
              ["Afdeling", ad.departments?.join(", ")], ["Plek", [c.city, c.country].filter(Boolean).join(", ")],
              ["LinkedIn", c.linkedinUrl && <a href={safeUrl(c.linkedinUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-violet-300 hover:underline">profiel ↗</a>],
              ["Twitter", ad.twitter && <a href={safeUrl(ad.twitter) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-violet-300 hover:underline">profiel ↗</a>],
              ["Apollo ID", c.apolloPersonId && <code className="text-xs text-faint">{c.apolloPersonId}</code>],
            ]} />
            {ad.history && ad.history.length > 0 && (
              <div className="mt-4 border-t border-line pt-3"><div className="mb-2 text-xs text-faint">Loopbaan</div>
                <ul className="space-y-1 text-xs">{ad.history.map((h, i) => <li key={i}><span className="text-ink">{h.title}</span> <span className="text-muted">· {h.organization_name}</span> {h.current && <Pill tone="accent">nu</Pill>}</li>)}</ul></div>)}
          </Card>
          {co && (
            <Card title="Context bedrijf" right={<Link href={`/companies/${co.id}`} className="text-xs text-muted hover:text-ink">Bewerk →</Link>}>
              <KV items={[["Trigger", co.trigger ?? <span className="text-faint">–</span>], ["Gebruikt nu", co.currentSolution ?? <span className="text-faint">–</span>], ["Branche", co.industry], ["FTE", co.employeeCount]]} />
            </Card>)}
          <Card title="Kanalen">
            <div className="space-y-3 text-sm">
              <form action={setLinkedinStatus} className="flex items-center gap-2">
                <input type="hidden" name="contactId" value={id} />
                <span className="w-20 text-xs text-faint">LinkedIn</span>
                <select name="status" defaultValue={c.linkedinStatus ?? ""} className="flex-1 rounded-lg px-2 py-1.5 text-xs">
                  {[["", "–"], ["visited", "bekeken"], ["requested", "verzoek gestuurd"], ["connected", "geconnect"], ["messaged", "bericht gestuurd"], ["replied", "gereageerd"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <Button variant="ghost">Zet</Button>
              </form>
              {c.linkedinUrl && <a href={safeUrl(c.linkedinUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className="block text-xs text-violet-300 hover:underline">LinkedIn-profiel ↗</a>}
              <div className="flex items-start gap-2"><span className="w-20 shrink-0 text-xs text-faint">Scan-link</span>
                {c.refCode ? <code className="break-all text-xs text-muted">{scanLink(c.refCode)}</code> : <span className="text-xs text-faint">komt bij inschrijving</span>}</div>
            </div>
            {openTasks.length > 0 && <ul className="mt-4 space-y-2 border-t border-line pt-3">{openTasks.slice(0, 8).map((t) => (
              <li key={t.id} className="flex items-center gap-2 text-xs">
                <Pill tone={t.status === "open" ? "accent" : "neutral"}>{t.status}</Pill>
                <span className="flex-1 truncate">{t.title ?? CHANNELS[t.kind]?.label} <span className="text-faint">· {t.dueAt.toLocaleDateString("nl-NL")}</span></span>
                {t.status === "open" && <form action={completeTaskAction}><input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="outcome" value="done" /><button className="text-emerald-300 hover:underline">klaar</button></form>}
              </li>))}</ul>}
            <form action={addTaskAction} className="mt-4 flex gap-2 border-t border-line pt-3">
              <input type="hidden" name="contactId" value={id} />{co && <input type="hidden" name="companyId" value={co.id} />}
              <input name="title" placeholder="Taak, bv. bellen na de scan" className="flex-1 rounded-lg px-2 py-1.5 text-xs" />
              <input type="date" name="dueAt" className="rounded-lg px-2 py-1.5 text-xs" />
              <Button variant="ghost">+</Button>
            </form>
          </Card>

          <Card title="Reply plakken">
            <form action={classifyPastedReply} className="space-y-2">
              <input type="hidden" name="contactId" value={id} />
              <textarea name="text" rows={3} className="w-full rounded-lg px-3 py-2 text-sm" placeholder="Plak de reply uit je inbox. Claude labelt hem; positief = Slack." />
              <Button variant="ghost">Classificeer</Button>
            </form>
          </Card>
          <Card title="Notities">
            <form action={savePersonNotes} className="space-y-2">
              <input type="hidden" name="contactId" value={id} />
              <textarea name="notes" rows={4} defaultValue={c.notes ?? ""} className="w-full rounded-lg px-3 py-2 text-sm" placeholder="Wat weet je van deze persoon?" />
              <Button variant="ghost">Opslaan</Button>
            </form>
            <form action={addNote} className="mt-3 flex gap-2 border-t border-line pt-3">
              <input type="hidden" name="contactId" value={id} />
              <input name="text" className="flex-1 rounded-lg px-3 py-1.5 text-sm" placeholder="Log een belletje, DM, gesprek…" />
              <Button variant="ghost">Log</Button>
            </form>
          </Card>
          <Card title="Campagnes">
            <Table head={["Campagne", "Variant", "Status"]} empty="Nog niet ingeschreven."
              rows={enr.map(({ e, v, camp }) => [<Link key="c" href={`/campaigns/${camp.id}`} className="hover:underline">{camp.name}</Link>, <Pill key="v" tone="accent">{v.key}</Pill>, <span key="s" className="text-xs">{e.status}{e.error && <span className="text-bad"> · {e.error.slice(0, 60)}</span>}</span>])} />
          </Card>
        </div>
      </div>
    </>
  );
}
