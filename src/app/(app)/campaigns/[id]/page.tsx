import { isUuid } from "@/lib/ids";
import { eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, Button, Field, pct, PageHeader, Pill, Stat, Notice } from "@/components/ui";
import { InlineBar } from "@/components/funnel";
import { DraftChecker } from "@/components/draft-checker";
import { variantFunnel, zScore } from "@/lib/stats";
import { FORMATS } from "@/lib/playbook";
import { upsertVariant, toggleVariant, setCampaignStatus, enrollNow, setCampaignMailbox } from "../../actions";
import { ANGLES, OFFERS, MAX_STEPS } from "@/lib/angles";
import { TIER_INFO } from "@/lib/signals";
import { VARS } from "@/lib/vars";
import { ROLE_LABEL } from "@/lib/roles";
import { CHANNELS } from "@/lib/services/tasks";

/** Aanbevolen ritme voor een nieuwe variant: LinkedIn en mail om en om. */
const DEFAULT_CADENCE = [
  { channel: "linkedin_visit", delay: 0, body: "" },
  { channel: "email", delay: 1, body: "Hoi {{first_name}},\n\n{{vibe_hook}}\n\n" },
  { channel: "linkedin_connect", delay: 2, body: "" },
  { channel: "email", delay: 3, body: "" },
  { channel: "linkedin_dm", delay: 2, body: "" },
  { channel: "email", delay: 4, body: "" },
];

export const dynamic = "force-dynamic";
/** Acties op deze pagina roepen Claude, Apollo of Securitycheck aan: ruim de tijd geven. */
export const maxDuration = 120;
const CAMPAIGN_STATUS: Record<string, string> = { draft: "concept", active: "actief", paused: "gepauzeerd", done: "afgerond" };

export default async function Campaign({ params, searchParams }: PageProps<"/campaigns/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const d = db();
  const [[c], funnel, vs, boxes] = await Promise.all([
    d.select().from(schema.campaigns).where(eq(schema.campaigns.id, id)),
    variantFunnel(id),
    d.select().from(schema.variants).where(eq(schema.variants.campaignId, id)).orderBy(schema.variants.key),
    d.select({ id: schema.mailboxes.id, email: schema.mailboxes.email }).from(schema.mailboxes).where(eq(schema.mailboxes.active, true)),
  ]);
  if (!c) notFound();
  const [[tg], allSteps] = await Promise.all([
    c.targetGroupId ? d.select().from(schema.targetGroups).where(eq(schema.targetGroups.id, c.targetGroupId)) : Promise.resolve([]),
    vs.length ?  d.select().from(schema.variantSteps).where(inArray(schema.variantSteps.variantId, vs.map((v) => v.id))) : Promise.resolve([]),
  ]);
  const stepOf = (vid: string | undefined, n: number) => allSteps.find((x) => x.variantId === vid && x.stepNo === n);
  const base = funnel[0];
  const nextKey = String.fromCharCode(65 + vs.length);
  const tot = funnel.reduce((a, f) => ({ sent: a.sent + f.sent, positive: a.positive + f.positive, meetings: a.meetings + f.meetings, replied: a.replied + f.replied }), { sent: 0, positive: 0, meetings: 0, replied: 0 });
  const maxRate = Math.max(0.0001, ...funnel.map((f) => (f.sent ? f.positive / f.sent : 0)));

  return (
    <>
      <PageHeader eyebrow="Campagne" title={c.name}
        sub={<>{tg && <Link href={`/target-groups/${tg.id}`} className="text-ink hover:underline">{tg.name}</Link>} · max {c.dailyNewContactLimit} nieuwe contacten/dag · <Pill tone={c.status === "active" ? "good" : "neutral"}>{CAMPAIGN_STATUS[c.status] ?? c.status}</Pill></>}
        right={<>
          <form action={setCampaignMailbox} className="flex items-center gap-2"><input type="hidden" name="campaignId" value={id} />
            <select name="mailboxId" defaultValue={c.mailboxId ?? ""} className="rounded-lg px-2 py-1.5 text-xs" aria-label="Verstuurt vanaf">
              <option value="">Vanaf: alle mailboxen</option>{boxes.map((m) => <option key={m.id} value={m.id}>Vanaf: {m.email}</option>)}
            </select>
            <span className="text-xs text-faint">LinkedIn:</span>{["A", "B", "C"].map((t) => <label key={t} className="flex items-center gap-1 text-xs"><input type="checkbox" name="linkedinTiers" value={t} defaultChecked={c.linkedinTiers.includes(t)} />{t}</label>)}
            <input name="dailyNewContactLimit" type="number" defaultValue={c.dailyNewContactLimit} className="w-16 rounded-lg px-2 py-1.5 text-xs" aria-label="Nieuwe per dag" title="Nieuwe mensen per dag" /><span className="text-xs text-faint">/dag</span>
            <Button variant="ghost">Opslaan</Button></form>
          <form action={setCampaignStatus}><input type="hidden" name="campaignId" value={id} /><input type="hidden" name="status" value={c.status === "active" ? "paused" : "active"} /><Button variant="ghost">{c.status === "active" ? "❚❚ Pauzeren" : "▶ Activeren"}</Button></form>
          <form action={enrollNow}><input type="hidden" name="campaignId" value={id} /><Button variant="vibe" confirm={`Tot ${c.dailyNewContactLimit} nieuwe mensen inschrijven? Zij krijgen de komende werkdagen de eerste mail.`}>Volgende batch inschrijven</Button></form>
        </>} />
      {typeof sp.ingeschreven === "string" && (Number(sp.ingeschreven) > 0
        ? <Notice>✓ {sp.ingeschreven} {Number(sp.ingeschreven) === 1 ? "persoon" : "mensen"} ingeschreven. De eerste mails gaan binnen het verzendvenster (werkdagen 8:30–17:30) de deur uit.{typeof sp.reden === "string" && <span className="block text-amber-200">Let op: {sp.reden}</span>}</Notice>
        : <Notice tone="warn">Niemand ingeschreven{typeof sp.reden === "string" ? `: ${sp.reden}` : ". Er zijn geen nieuwe mensen in de doelgroep die nog niet benaderd zijn."}</Notice>)}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Verstuurd" value={tot.sent} />
        <Stat label="Reply rate" value={pct(tot.replied, tot.sent)} />
        <Stat label="Positief" value={pct(tot.positive, tot.sent)} sub={`${tot.positive} replies`} />
        <Stat hero label="Vibe checks" value={tot.meetings} />
      </div>

      <Card title="Varianten – resultaten">
        <Table head={["Variant", "Format", "Verstuurd", "Reply", "Positief", "Vibe check", "Bounce", "Afmeld", "z vs A", ""]}
          empty="Voeg hieronder minimaal twee varianten toe."
          rows={funnel.map((f) => {
            const v = vs.find((x) => x.id === f.variant_id);
            const z = base && f.variant_id !== base.variant_id ? zScore(base.positive, base.sent, f.positive, f.sent) : null;
            return [
              <span key="v" className="flex items-center gap-2"><Pill tone="accent">{f.key}</Pill><span className={f.active ? "" : "text-faint line-through"}>{f.name}</span></span>,
              <span key="f" className="text-xs text-muted">{FORMATS[(v?.format ?? "custom") as keyof typeof FORMATS]?.name}<br /><span className="text-faint">{v?.angle ? ANGLES[v.angle]?.name : "geen angle"} · {v?.offer ? OFFERS[v.offer]?.name : "–"}{v?.tiers.length ? ` · tier ${v.tiers.join("")}` : ""}{v?.roles.length ? ` · ${v.roles.map((r) => ROLE_LABEL[r]).join(" + ")}` : ""}</span><br /><span className="text-faint">{allSteps.filter((x) => x.variantId === v?.id).map((x) => CHANNELS[x.channel]?.short ?? x.channel).join(" → ")}</span></span>,
              <span key="s" className="tabular-nums">{f.sent}</span>, pct(f.replied, f.sent),
              <InlineBar key="p" value={f.sent ? f.positive / f.sent : 0} max={maxRate} label={pct(f.positive, f.sent)} />,
              pct(f.meetings, f.sent),
              <span key="b" className={f.sent && f.bounced / f.sent > 0.02 ? "font-semibold text-bad" : ""}>{pct(f.bounced, f.sent)}</span>,
              pct(f.unsub, f.sent),
              z === null ? <span key="z" className="text-faint">–</span> : <span key="z" className={Math.abs(z) > 1.96 ? "font-semibold text-good" : "text-faint"}>{z.toFixed(2)}</span>,
              <form key="t" action={toggleVariant}><input type="hidden" name="variantId" value={f.variant_id} /><input type="hidden" name="campaignId" value={id} /><Button variant="ghost">{f.active ? "Uit" : "Aan"}</Button></form>,
            ];
          })} />
        <p className="mt-3 text-xs text-faint">|z| &gt; 1,96 ≈ significant verschil in positieve replies t.o.v. A. Reken op ±150–300 verstuurd per variant. Bounce &gt; 2% = rood: stop en check data/domein.</p>
      </Card>

      {[...vs, null].map((v) => (
        <Card key={v?.id ?? "new"} title={v ? <span className="flex items-center gap-2"><Pill tone="accent">{v.key}</Pill> {v.name}</span> : `+ Nieuwe variant ${nextKey}`}>
          <form action={upsertVariant} className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <input type="hidden" name="campaignId" value={id} />
            <input type="hidden" name="key" value={v?.key ?? nextKey} />
            <div className="space-y-3">
              <Field label="Naam" name="name" defaultValue={v?.name} placeholder="Snel gebouwd – Supabase-hook" />
              <div className="grid gap-3 md:grid-cols-2">
                <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Angle (welke pijn)</span>
                  <select name="angle" defaultValue={v?.angle ?? ""} className="w-full rounded-lg px-3 py-2">
                    <option value="">–</option>{Object.entries(ANGLES).map(([k, a]) => <option key={k} value={k}>{a.name}</option>)}
                  </select></label>
                <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Aanbod</span>
                  <select name="offer" defaultValue={v?.offer ?? ""} className="w-full rounded-lg px-3 py-2">
                    <option value="">–</option>{Object.entries(OFFERS).map(([k, o]) => <option key={k} value={k}>{o.name}</option>)}
                  </select></label>
              </div>
              <div className="text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Voor welke tiers? (niks aangevinkt = alle)</span>
                <div className="flex gap-4">{["A", "B", "C"].map((t) => <label key={t} className="flex items-center gap-1.5 text-muted"><input type="checkbox" name="tiers" value={t} defaultChecked={v?.tiers.includes(t)} className="h-4 w-4 rounded" /> {TIER_INFO[t].name}</label>)}</div></div>
              <div className="text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Voor wie? (niks aangevinkt = iedereen; &ldquo;founder + CTO&rdquo; telt voor allebei)</span>
                <div className="flex gap-4">{[["founder", "Founder/CEO – zakelijk risico"], ["tech", "CTO/tech – technisch"]].map(([r, l]) => <label key={r} className="flex items-center gap-1.5 text-muted"><input type="checkbox" name="roles" value={r} defaultChecked={v?.roles.includes(r)} className="h-4 w-4 rounded" /> {l}</label>)}</div></div>
              <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Format</span>
                <select name="format" defaultValue={v?.format ?? "nine_word"} className="w-full rounded-lg px-3 py-2">
                  {Object.entries(FORMATS).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
                </select></label>
              <Field label="Wat test je? (één variabele)" name="testedVariable" defaultValue={v?.testedVariable} placeholder="Angle: snel gebouwd vs due diligence" />
              <Field label="Hypothese" name="hypothesis" defaultValue={v?.hypothesis} placeholder="Een concrete stack-observatie levert meer positieve replies op dan een algemene vraag" />
            </div>
            <div className="space-y-3">
              <Field label="Onderwerp van de eerste mail (kort, klein, geen clickbait)" name="subject" defaultValue={v?.subject} placeholder="app.{{domain}}" />
              <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Versturen via</span>
                <select name="sendVia" defaultValue={v?.sendVia ?? "gmail"} className="w-full rounded-lg px-3 py-2">
                  <option value="gmail">Gmail – het CRM verstuurt zelf vanuit je eigen adres (aanbevolen)</option>
                  <option value="apollo">Apollo-sequence</option>
                </select></label>
              <Field label="Apollo sequence ID (alleen bij Apollo)" name="apolloSequenceId" defaultValue={v?.apolloSequenceId} placeholder="zie Instellingen" />
              <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="requiresHook" defaultChecked={v?.requiresHook ?? true} className="h-4 w-4 rounded" /> Alleen mensen met een goedgekeurde hook</label>
              <div className="rounded-xl bg-white/[0.03] p-3 text-xs text-muted ring-1 ring-inset ring-line">
                <div className="mb-1 font-medium text-ink">Variabelen</div>
                <ul className="space-y-0.5">{Object.entries(VARS).map(([k, d]) => <li key={k}><code className="text-violet-300">{`{{${k}}}`}</code> {d}</li>)}</ul>
                <p className="mt-2 text-faint">Een lead komt alleen in deze variant als élke gebruikte variabele een waarde heeft. Dus {"{{mail_finding}}"} = alleen spoofbare domeinen.</p>
              </div>
            </div>
            <div className="space-y-3 border-t border-line pt-4 lg:col-span-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm font-medium">Reeks</span>
                <span className="text-xs text-faint">Mails na de eerste gaan als reply in hetzelfde gesprek · LinkedIn-stappen verschijnen op <Link href="/today" className="text-ink underline">Vandaag</Link> · een reply (mail of LinkedIn) of zelfscan stopt alles.</span></div>
              {Array.from({ length: MAX_STEPS }, (_, i) => i + 1).map((n) => {
                const st = v ? stepOf(v.id, n) : null;
                const dflt = v ? null : DEFAULT_CADENCE[n - 1];
                return (
                  <div key={n} className="grid gap-3 rounded-xl border border-line p-3 md:grid-cols-[220px_1fr]">
                    <div className="space-y-2 text-xs text-muted">
                      <div className="font-medium text-ink">Stap {n}</div>
                      <select name={`ch${n}`} defaultValue={st?.channel ?? dflt?.channel ?? "none"} className="w-full rounded-lg px-2 py-1.5 text-xs">
                        <option value="none">– geen –</option>{Object.entries(CHANNELS).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
                      </select>
                      {n > 1 && <div className="flex items-center gap-2"><input type="number" name={`delay${n}`} min={0} max={30} defaultValue={st?.delayDays ?? dflt?.delay ?? 3} className="w-14 rounded-md px-2 py-1 text-xs" /> werkdagen na stap {n - 1}</div>}
                    </div>
                    <DraftChecker name={`body${n}`} template rows={3} label="" defaultValue={st?.body ?? dflt?.body ?? ""} />
                  </div>);
              })}
            </div>
            <div className="lg:col-span-2"><Button>{v ? "Opslaan" : "Variant toevoegen"}</Button></div>
          </form>
        </Card>
      ))}
    </>
  );
}
