import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { Card, Table, Button, Field } from "@/components/ui";
import { addSuppression } from "../actions";

export const dynamic = "force-dynamic";

const ENV: [string, string][] = [
  ["DATABASE_URL", "Neon, automatisch via Vercel"],
  ["APOLLO_API_KEY", "Sourcen, verrijken, sequences, tracking"],
  ["APOLLO_EMAIL_ACCOUNT_ID", "Mailbox waarmee Apollo verstuurt (tabel hieronder)"],
  ["APOLLO_HOOK_FIELD_ID", "ID van custom field vibe_hook (tabel hieronder)"],
  ["ANTHROPIC_API_KEY", "Research, AI-concepten, concept-check, reply-labels"],
  ["SLACK_WEBHOOK_ACQUISITIE", "Positieve replies + hete leads"],
  ["SLACK_WEBHOOK_VIBECHECK", "Geboekte vibe checks"],
  ["CRON_SECRET", "Automatisch gezet"], ["WEBHOOK_SECRET", "Automatisch gezet"],
  ["CRM_USER", "Login"], ["CRM_PASSWORD", "Login"],
];

const STEPS: [string, string[]][] = [
  ["Apollo", [
    "Apollo → Settings → Integrations → API → Create new key. Kies 'Master key' (nodig voor sequences en contacten). Zet hem in Vercel als APOLLO_API_KEY.",
    "Settings → Mailboxes: koppel de mailboxen van je verzenddomeinen (niet het hoofddomein). Hun ID verschijnt hieronder → APOLLO_EMAIL_ACCOUNT_ID.",
    "Settings → Objects/Fields → Contacts → nieuw tekstveld 'vibe_hook'. ID verschijnt hieronder → APOLLO_HOOK_FIELD_ID.",
    "Engage → Sequences: per variant één sequence. Stap 1 = handmatige of automatische mail met {{first_name}} en {{vibe_hook}}. Sequence-ID hieronder → plak op de variant.",
    "Bij een doelgroep plak je Apollo-zoekfilters als JSON (locatie, aantal medewerkers, keywords, functietitels). Tip: bouw de zoekopdracht eerst in Apollo zelf.",
  ]],
  ["Anthropic (Claude)", [
    "console.anthropic.com → API Keys → Create key. Zet in Vercel als ANTHROPIC_API_KEY.",
    "Waarvoor: bedrijfsresearch (feiten, triggers, beste format, disqualifiers), concepten van hooks/mails binnen de 5 regels, de regel-check op je concepten, en het labelen van replies (positief → Slack).",
    "Zonder key werkt alles behalve die AI-knoppen; de woorden/regel-check werkt altijd.",
  ]],
  ["Slack", [
    "api.slack.com/apps → Create New App → From scratch → Incoming Webhooks aan → Add New Webhook → kies het acquisitie-kanon kanaal. URL → SLACK_WEBHOOK_ACQUISITIE.",
    "Nog een webhook voor het vibe-check kanaal → SLACK_WEBHOOK_VIBECHECK.",
  ]],
  ["Na invullen", ["Vercel → project crm → Deployments → ⋯ → Redeploy. Kom daarna terug op deze pagina: alles hierboven moet ✓ zijn."]],
];

async function safe<T>(fn: () => Promise<T>): Promise<T | string> {
  try { return await fn(); } catch (e) { return e instanceof Error ? e.message : String(e); }
}

export default async function Settings() {
  const [seqs, accounts, fields] = await Promise.all([safe(apollo.listSequences), safe(apollo.listEmailAccounts), safe(apollo.listCustomFields)]);
  const supp = await db().select().from(schema.suppressions).orderBy(desc(schema.suppressions.createdAt)).limit(100);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Instellingen</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <Card title="Configuratie (Vercel → crm → Settings → Environment Variables)">
          <Table head={["Variabele", "Waarvoor", ""]} rows={ENV.map(([k, why]) => [<code key="k" className="text-xs">{k}</code>, <span key="w" className="text-xs text-muted">{why}</span>,
            process.env[k] || (k === "APOLLO_HOOK_FIELD_ID" && process.env.APOLLO_OPENER_FIELD_ID) ? <span key="s" className="text-good">✓</span> : <span key="s" className="text-bad">✗</span>])} />
        </Card>
        <Card title="Zo koppel je alles">
          <div className="space-y-5">{STEPS.map(([title, items]) => (
            <div key={title}><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">{title}</div>
              <ol className="space-y-1.5 text-sm text-muted">{items.map((t, i) => <li key={i} className="flex gap-2"><span className="text-faint">{i + 1}.</span><span>{t}</span></li>)}</ol></div>))}</div>
        </Card>
      </div>
      <div className="grid gap-6 md:grid-cols-3">
        <Card title="Apollo sequences (→ variant)">
          {typeof seqs === "string" ? <p className="text-sm text-bad">{seqs}</p> :
            <Table head={["Naam", "ID"]} rows={seqs.map((s) => [s.name, <code key="i" className="text-xs">{s.id}</code>])} />}
        </Card>
        <Card title="Afzender-mailboxen (→ APOLLO_EMAIL_ACCOUNT_ID)">
          {typeof accounts === "string" ? <p className="text-sm text-bad">{accounts}</p> :
            <Table head={["E-mail", "ID"]} rows={accounts.map((a) => [a.email, <code key="i" className="text-xs">{a.id}</code>])} />}
        </Card>
        <Card title="Custom fields (vibe_hook → APOLLO_HOOK_FIELD_ID)">
          {typeof fields === "string" ? <p className="text-sm text-bad">{fields}</p> :
            <Table head={["Naam", "ID"]} rows={fields.map((f) => [f.name, <code key="i" className="text-xs">{f.id}</code>])} />}
        </Card>
      </div>
      <Card title="Suppressielijst (nooit mailen)">
        <form action={addSuppression} className="mb-4 flex items-end gap-2"><div className="flex-1"><Field label="E-mail of domein (bv. klanten, partners, concurrenten)" name="value" /></div><Button>Toevoegen</Button></form>
        <Table head={["E-mail", "Domein", "Reden", "Sinds"]} rows={supp.map((s) => [s.email ?? "–", s.domain ?? "–", s.reason, s.createdAt.toLocaleDateString("nl-NL")])} />
      </Card>
    </>
  );
}
