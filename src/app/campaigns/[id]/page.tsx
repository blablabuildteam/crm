import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, Button, Field, pct } from "@/components/ui";
import { variantFunnel, zScore } from "@/lib/stats";
import { upsertVariant, toggleVariant, setCampaignStatus, enrollNow } from "../../actions";

export const dynamic = "force-dynamic";

export default async function Campaign({ params }: PageProps<"/campaigns/[id]">) {
  const { id } = await params;
  const d = db();
  const [c] = await d.select().from(schema.campaigns).where(eq(schema.campaigns.id, id));
  if (!c) notFound();
  const funnel = await variantFunnel(id);
  const vs = await d.select().from(schema.variants).where(eq(schema.variants.campaignId, id)).orderBy(schema.variants.key);
  const base = funnel[0];
  const nextKey = String.fromCharCode(65 + vs.length);

  return (
    <>
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-semibold">{c.name}</h1><p className="text-sm text-zinc-500">Status: {c.status} · max {c.dailyNewContactLimit} nieuwe contacten/dag</p></div>
        <div className="flex gap-2">
          <form action={setCampaignStatus}><input type="hidden" name="campaignId" value={id} /><input type="hidden" name="status" value={c.status === "active" ? "paused" : "active"} /><Button variant="ghost">{c.status === "active" ? "Pauzeren" : "Activeren"}</Button></form>
          <form action={enrollNow}><input type="hidden" name="campaignId" value={id} /><Button>Volgende batch inschrijven</Button></form>
        </div>
      </div>

      <Card title="Varianten – resultaten">
        <Table head={["Variant", "Ingeschreven", "Verstuurd", "Geopend*", "Geklikt", "Reply", "Positief", "Vibe check", "Bounce", "Afmeld", "z vs A", ""]}
          empty="Voeg hieronder minimaal twee varianten toe."
          rows={funnel.map((f) => {
            const z = base && f.variant_id !== base.variant_id ? zScore(base.positive, base.sent, f.positive, f.sent) : null;
            return [
              <span key="v"><b>{f.key}</b> {f.name}{!f.active && " (uit)"}</span>, f.enrolled, f.sent, pct(f.opened, f.sent), pct(f.clicked, f.sent),
              pct(f.replied, f.sent), <b key="p">{pct(f.positive, f.sent)}</b>, pct(f.meetings, f.sent),
              <span key="b" className={f.sent && f.bounced / f.sent > 0.02 ? "text-red-600 font-semibold" : ""}>{pct(f.bounced, f.sent)}</span>,
              pct(f.unsub, f.sent), z === null ? "–" : <span key="z" className={Math.abs(z) > 1.96 ? "font-semibold" : "text-zinc-400"}>{z.toFixed(2)}</span>,
              <form key="t" action={toggleVariant}><input type="hidden" name="variantId" value={f.variant_id} /><input type="hidden" name="campaignId" value={id} /><Button variant="ghost">{f.active ? "Uit" : "Aan"}</Button></form>,
            ];
          })} />
        <p className="mt-2 text-xs text-zinc-500">|z| &gt; 1.96 ≈ significant verschil in positieve replies t.o.v. variant A. Reken op ±150–300 verstuurd per variant voordat je conclusies trekt. Bounce &gt; 2% = rood: stop en check data/domein.</p>
      </Card>

      {vs.map((v) => (
        <Card key={v.id} title={`Variant ${v.key}: ${v.name}`}>
          <VariantForm campaignId={id} v={v} />
        </Card>
      ))}
      <Card title={`Nieuwe variant ${nextKey}`}>
        <VariantForm campaignId={id} v={{ key: nextKey }} />
      </Card>
    </>
  );
}

function VariantForm({ campaignId, v }: { campaignId: string; v: Partial<typeof schema.variants.$inferSelect> }) {
  return (
    <form action={upsertVariant} className="grid gap-3 md:grid-cols-2">
      <input type="hidden" name="campaignId" value={campaignId} />
      <input type="hidden" name="key" value={v.key} />
      <Field label="Naam" name="name" defaultValue={v.name} placeholder="Nieuwsgierig / korte vraag" />
      <Field label="Apollo sequence ID" name="apolloSequenceId" defaultValue={v.apolloSequenceId} placeholder="zie Instellingen" />
      <div className="md:col-span-2"><Field label="Hypothese" name="hypothesis" defaultValue={v.hypothesis} placeholder="Een vraag i.p.v. een pitch levert meer replies op" /></div>
      <Field label="Onderwerp (referentie; staat in Apollo)" name="subject" defaultValue={v.subject} />
      <div />
      <div className="md:col-span-2"><Field label="Body (referentie; gebruik {{vibe_opener}} in Apollo)" name="body" textarea defaultValue={v.body} /></div>
      <div className="md:col-span-2"><Field label="Instructie voor Claude-opener (leeg = geen AI-personalisatie)" name="personalizationPrompt" textarea defaultValue={v.personalizationPrompt}
        placeholder="Verwijs naar iets specifieks van het bedrijf en eindig met een lichte vraag over hoe ze nu met AI/automatisering omgaan." /></div>
      <div><Button>Opslaan</Button></div>
    </form>
  );
}
