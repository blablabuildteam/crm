import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Card, Table, Button, StageBadge } from "@/components/ui";
import { classifyPastedReply, addNote, setStage } from "../../actions";

export const dynamic = "force-dynamic";

export default async function Contact({ params }: PageProps<"/contacts/[id]">) {
  const { id } = await params;
  const d = db();
  const [row] = await d.select({ c: schema.contacts, co: schema.companies }).from(schema.contacts)
    .leftJoin(schema.companies, eq(schema.contacts.companyId, schema.companies.id)).where(eq(schema.contacts.id, id));
  if (!row) notFound();
  const { c, co } = row;
  const timeline = await d.select({ ev: schema.events, cls: schema.replyClassifications }).from(schema.events)
    .leftJoin(schema.replyClassifications, eq(schema.replyClassifications.eventId, schema.events.id))
    .where(eq(schema.events.contactId, id)).orderBy(desc(schema.events.occurredAt));
  const enr = await d.select({ e: schema.enrollments, v: schema.variants, camp: schema.campaigns }).from(schema.enrollments)
    .innerJoin(schema.variants, eq(schema.enrollments.variantId, schema.variants.id))
    .innerJoin(schema.campaigns, eq(schema.enrollments.campaignId, schema.campaigns.id)).where(eq(schema.enrollments.contactId, id));

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">{c.firstName} {c.lastName} <StageBadge stage={c.stage} /></h1>
        <p className="text-sm text-zinc-600">{c.title} · {co?.name} {co?.domain && `(${co.domain})`} · {c.email} {c.linkedinUrl && <a className="text-indigo-600" href={c.linkedinUrl}>LinkedIn</a>}</p>
      </div>
      <div className="grid gap-6 md:grid-cols-3">
        <Card title="Fase">
          <form action={setStage} className="flex gap-2">
            <input type="hidden" name="contactId" value={id} />
            <select name="stage" defaultValue={c.stage} className="rounded-lg border px-2 py-1 text-sm">{schema.stageEnum.enumValues.map((s) => <option key={s}>{s}</option>)}</select>
            <Button variant="ghost">Zet</Button>
          </form>
        </Card>
        <Card title="Reply plakken → Claude classificeert">
          <form action={classifyPastedReply} className="space-y-2">
            <input type="hidden" name="contactId" value={id} />
            <textarea name="text" rows={3} className="w-full rounded-lg border px-2 py-1 text-sm" placeholder="Plak hier de reply uit je inbox" />
            <Button>Classificeer</Button>
          </form>
        </Card>
        <Card title="Notitie">
          <form action={addNote} className="space-y-2">
            <input type="hidden" name="contactId" value={id} />
            <textarea name="text" rows={3} className="w-full rounded-lg border px-2 py-1 text-sm" />
            <Button variant="ghost">Opslaan</Button>
          </form>
        </Card>
      </div>
      <Card title="Campagnes">
        <Table head={["Campagne", "Variant", "Status", "AI-opener"]} empty="Nog niet ingeschreven."
          rows={enr.map(({ e, v, camp }) => [camp.name, `${v.key} – ${v.name}`, e.status + (e.error ? ` (${e.error.slice(0, 80)})` : ""), e.personalizedOpener ?? "–"])} />
      </Card>
      <Card title="Tijdlijn">
        <Table head={["Wanneer", "Type", "Bron", "Details"]} empty="Nog geen activiteit."
          rows={timeline.map(({ ev, cls }) => [ev.occurredAt.toLocaleString("nl-NL"), ev.type.replace("_", " "), ev.source,
            <div key="d" className="max-w-xl text-xs">
              {cls && <div className="font-medium">{cls.label} ({Math.round((cls.confidence ?? 0) * 100)}%) – {cls.summary} → {cls.suggestedNextStep}</div>}
              {typeof ev.payload?.text === "string" && <div className="whitespace-pre-wrap text-zinc-600">{ev.payload.text.slice(0, 600)}</div>}
              {typeof ev.payload?.subject === "string" && <div className="text-zinc-500">{ev.payload.subject}</div>}
            </div>])} />
      </Card>
    </>
  );
}
