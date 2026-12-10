import { eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, Button, Field, pct, PageHeader, Pill, Stat } from "@/components/ui";
import { InlineBar } from "@/components/funnel";
import { DraftChecker } from "@/components/draft-checker";
import { variantFunnel, zScore } from "@/lib/stats";
import { FORMATS } from "@/lib/playbook";
import { upsertVariant, toggleVariant, setCampaignStatus, enrollNow } from "../../actions";

export const dynamic = "force-dynamic";

export default async function Campaign({ params }: PageProps<"/campaigns/[id]">) {
  const { id } = await params;
  const d = db();
  const [c] = await d.select().from(schema.campaigns).where(eq(schema.campaigns.id, id));
  if (!c) notFound();
  const [tg] = c.targetGroupId ? await d.select().from(schema.targetGroups).where(eq(schema.targetGroups.id, c.targetGroupId)) : [];
  const funnel = await variantFunnel(id);
  const vs = await d.select().from(schema.variants).where(eq(schema.variants.campaignId, id)).orderBy(schema.variants.key);
  const allSteps = vs.length ? await d.select().from(schema.variantSteps).where(inArray(schema.variantSteps.variantId, vs.map((v) => v.id))) : [];
  const stepOf = (vid: string | undefined, n: number) => allSteps.find((x) => x.variantId === vid && x.stepNo === n);
  const base = funnel[0];
  const nextKey = String.fromCharCode(65 + vs.length);
  const tot = funnel.reduce((a, f) => ({ sent: a.sent + f.sent, positive: a.positive + f.positive, meetings: a.meetings + f.meetings, replied: a.replied + f.replied }), { sent: 0, positive: 0, meetings: 0, replied: 0 });
  const maxRate = Math.max(0.0001, ...funnel.map((f) => (f.sent ? f.positive / f.sent : 0)));

  return (
    <>
      <PageHeader eyebrow="Campagne" title={c.name}
        sub={<>{tg && <Link href={`/target-groups/${tg.id}`} className="text-ink hover:underline">{tg.name}</Link>} · max {c.dailyNewContactLimit} nieuwe contacten/dag · <Pill tone={c.status === "active" ? "good" : "neutral"}>{c.status}</Pill></>}
        right={<>
          <form action={setCampaignStatus}><input type="hidden" name="campaignId" value={id} /><input type="hidden" name="status" value={c.status === "active" ? "paused" : "active"} /><Button variant="ghost">{c.status === "active" ? "❚❚ Pauzeren" : "▶ Activeren"}</Button></form>
          <form action={enrollNow}><input type="hidden" name="campaignId" value={id} /><Button variant="vibe">Volgende batch inschrijven</Button></form>
        </>} />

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
              <span key="f" className="text-xs text-muted">{FORMATS[(v?.format ?? "custom") as keyof typeof FORMATS]?.name}<br /><span className="text-faint">via {v?.sendVia ?? "gmail"} · {allSteps.filter((x) => x.variantId === v?.id).length} stap(pen)</span></span>,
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
              <Field label="Naam" name="name" defaultValue={v?.name} placeholder="Vacature-hook" />
              <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Format</span>
                <select name="format" defaultValue={v?.format ?? "nine_word"} className="w-full rounded-lg px-3 py-2">
                  {Object.entries(FORMATS).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
                </select></label>
              <Field label="Wat test je? (één variabele)" name="testedVariable" defaultValue={v?.testedVariable} placeholder="Format: vacature vs 9-woorden" />
              <Field label="Hypothese" name="hypothesis" defaultValue={v?.hypothesis} placeholder="Een vacature als aanleiding voelt minder koud en levert meer positieve replies op" />
              <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-muted">Versturen via</span>
                <select name="sendVia" defaultValue={v?.sendVia ?? "gmail"} className="w-full rounded-lg px-3 py-2">
                  <option value="gmail">Gmail – het CRM verstuurt zelf vanuit je eigen adres (aanbevolen)</option>
                  <option value="apollo">Apollo-sequence</option>
                </select></label>
              <Field label="Apollo sequence ID (alleen bij Apollo)" name="apolloSequenceId" defaultValue={v?.apolloSequenceId} placeholder="zie Instellingen" />
              <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="requiresHook" defaultChecked={v?.requiresHook ?? true} className="h-4 w-4 rounded" /> Alleen mensen met een goedgekeurde hook</label>
            </div>
            <div className="space-y-3">
              <Field label="Onderwerp (kort, klein, geen clickbait)" name="subject" defaultValue={v?.subject} placeholder="vraagje over de vacature" />
              <DraftChecker name="body" template format={v?.format} rows={7} label="Body (referentie; dezelfde tekst staat in de Apollo-sequence)"
                defaultValue={v?.body ?? `Hoi {{first_name}},\n\n{{vibe_hook}}\n\n`} />
              <p className="text-xs text-faint">Variabelen: {"{{first_name}}"}, {"{{company}}"}, {"{{city}}"}, {"{{vibe_hook}}"} (de goedgekeurde hook per persoon). Zie <Link href="/playbook" className="text-ink underline">playbook</Link> voor voorbeelden.</p>
            </div>
            <div className="grid gap-4 border-t border-line pt-4 lg:col-span-2 lg:grid-cols-2">
              {[2, 3].map((n) => (
                <div key={n} className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <span className="font-medium text-ink">Opvolging {n - 1}</span> na
                    <input type="number" name={`delay${n}`} min={1} max={30} defaultValue={stepOf(v?.id, n)?.delayDays ?? (n === 2 ? 3 : 4)} className="w-14 rounded-md px-2 py-1 text-xs" />
                    werkdagen, als reply in hetzelfde gesprek. Leeg = geen.
                  </div>
                  <DraftChecker name={`body${n}`} template rows={4} label="" defaultValue={stepOf(v?.id, n)?.body ?? ""} />
                </div>
              ))}
              <p className="text-xs text-faint lg:col-span-2">Tip: houd opvolgingen nóg korter. Eén nieuw ding per mail (een resultaat, een voorbeeld, een makkelijke uitweg: &ldquo;zeg het als dit niet speelt, dan laat ik je met rust&rdquo;). Reageert iemand, dan stopt de reeks automatisch.</p>
            </div>
            <div className="lg:col-span-2"><Button>{v ? "Opslaan" : "Variant toevoegen"}</Button></div>
          </form>
        </Card>
      ))}
    </>
  );
}
