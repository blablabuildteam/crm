import { Suspense } from "react";
import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { Card, Table, Button, Field } from "@/components/ui";
import { addSuppression, updateMailbox } from "../actions";
import { sentTodayByMailbox } from "@/lib/services/mail";
import { crmUrl } from "@/lib/slack";

export const dynamic = "force-dynamic";

const ENV: [string, string][] = [
  ["DATABASE_URL", "Neon, automatisch via Vercel"],
  ["APOLLO_API_KEY", "Sourcen, verrijken, sequences, tracking"],
  ["GOOGLE_CLIENT_ID", "Gmail koppelen (Google Cloud OAuth-client)"],
  ["GOOGLE_CLIENT_SECRET", "Gmail koppelen"],
  ["AUTH_SECRET", "Versleutelt het Gmail-token (automatisch gezet)"],
  ["APP_URL", "Vaste URL voor de Google-koppeling"],
  ["SCAN_URL", "Basis van de persoonlijke zelfscan-link ({{scan_link}} = SCAN_URL?ref=code). Standaard blablabuild.com/vibe-check"],
  ["APOLLO_EMAIL_ACCOUNT_ID", "Alleen als je via Apollo-sequences verstuurt"],
  ["APOLLO_HOOK_FIELD_ID", "ID van custom field vibe_hook (tabel hieronder)"],
  ["ANTHROPIC_API_KEY", "Research, AI-concepten, concept-check, reply-labels"],
  ["SLACK_WEBHOOK_ACQUISITIE", "Positieve replies + hete leads"],
  ["SLACK_WEBHOOK_VIBECHECK", "Geboekte vibe checks"],
  ["CRON_SECRET", "Automatisch gezet"], ["WEBHOOK_SECRET", "Automatisch gezet"],
  ["CRM_USER", "Login"], ["CRM_PASSWORD", "Login"],
];

const STEPS: [string, string[]][] = [
  ["Gmail (versturen vanuit je eigen adres)", [
    "console.cloud.google.com → maak een project (bv. 'crm') in het Workspace-account van blablabuild.",
    "APIs & Services → Library → zet 'Gmail API' aan.",
    "APIs & Services → OAuth consent screen → User type: Internal (dan is geen Google-verificatie nodig) → app-naam 'Vibe Check CRM'.",
    `APIs & Services → Credentials → Create credentials → OAuth client ID → Web application. Authorized redirect URI: ${crmUrl("/api/google/callback")} (zet ook het oude https://crm-blablabuild.vercel.app/api/google/callback erbij, dan werkt koppelen via beide adressen).`,
    "Client ID en Client secret in Vercel als GOOGLE_CLIENT_ID en GOOGLE_CLIENT_SECRET → Redeploy.",
    "Kom hier terug → 'Koppel Gmail' → log in met het adres waar je vanuit wilt mailen → vul afzendernaam en handtekening in.",
  ]],
  ["Zelfscan (MCP) koppelen", [
    `Laat de zelfscan na afloop een POST doen naar ${crmUrl("/api/webhooks/scan")} met header x-webhook-secret: <WEBHOOK_SECRET>.`,
    "JSON: { ref?, email?, name?, domain?, url?, score?, grade?, summary?, reportUrl?, findings?: [{ severity, title }] }. Minimaal ref, email, domain of url.",
    "ref komt uit de persoonlijke link ({{scan_link}}); zo zie je per variant/angle wie de scan echt doet. Zonder ref matcht het CRM op e-mail en daarna op domein; onbekend = nieuwe inbound lead.",
    "Gevolg: reeks stopt, tier gaat omhoog, opvolgtaak op Vandaag met een concept op het zwakste punt, en een melding in Slack #acquisitie.",
  ]],
  ["Apollo", [
    "Apollo → Settings → Integrations → API → Create new key. Kies 'Master key' (nodig voor sequences en contacten). Zet hem in Vercel als APOLLO_API_KEY.",
    "Apollo gebruiken we voor zoeken en verrijken. Versturen via Apollo kan ook (per variant te kiezen); koppel dan in Apollo een mailbox en zet de ID als APOLLO_EMAIL_ACCOUNT_ID.",
    "Settings → Objects/Fields → Contacts → nieuw tekstveld 'vibe_hook'. ID verschijnt hieronder → APOLLO_HOOK_FIELD_ID.",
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

async function ApolloTables() {
  const [seqs, accounts, fields] = await Promise.all([safe(apollo.listSequences), safe(apollo.listEmailAccounts), safe(apollo.listCustomFields)]);
  return (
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
  );
}

export default async function Settings({ searchParams }: PageProps<"/settings">) {
  const sp = await searchParams;
  const [mbs, sent, supp] = await Promise.all([
    db().select().from(schema.mailboxes).orderBy(schema.mailboxes.createdAt),
    sentTodayByMailbox(),
    db().select().from(schema.suppressions).orderBy(desc(schema.suppressions.createdAt)).limit(100),
  ]);
  const sentToday = Object.fromEntries(sent.map((r) => [r.mailboxId, r.n]));
  // Past het volume? Bij volle reeksen verstuurt een campagne per dag ±(nieuwe per dag × mails per persoon).
  const load = (await db().execute(sql`
    select coalesce(sum(c.daily_new_contact_limit * coalesce((
      select avg((select count(*) from variant_steps s where s.variant_id = v.id and s.channel = 'email'))
      from variants v where v.campaign_id = c.id and v.active and v.send_via = 'gmail'), 0)), 0)::float as demand
    from campaigns c where c.status = 'active'`)).rows[0] as { demand: number };
  const capacity = mbs.filter((m) => m.active).reduce((s, m) => s + m.dailyLimit, 0);
  const demand = Math.round(load.demand);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Instellingen</h1>
      {typeof sp.gmail === "string" && <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">✓ {sp.gmail} is gekoppeld. Vul hieronder je afzendernaam en handtekening in.</div>}
      {typeof sp.gmail_error === "string" && <div className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">Gmail koppelen mislukte: {sp.gmail_error}</div>}
      <Card title="Gmail – versturen vanuit je eigen adres" right={process.env.GOOGLE_CLIENT_ID
        ? <a href="/api/google/auth" className="vibe-bg rounded-lg px-3.5 py-2 text-sm font-semibold text-white">{mbs.length ? "+ Nog een adres koppelen" : "Koppel Gmail"}</a>
        : <span className="text-xs text-warn">Eerst GOOGLE_CLIENT_ID/SECRET instellen (zie hieronder)</span>}>
        {mbs.length === 0 ? <p className="text-sm text-muted">Nog geen adres gekoppeld. Het CRM verstuurt dan vanuit je eigen Gmail: mails staan gewoon in je Verzonden, replies komen in hetzelfde gesprek, en het CRM leest ze uit (Claude labelt, positief → Slack).</p> : (
          <div className="space-y-4">{mbs.map((m) => (
            <form key={m.id} action={updateMailbox} className="grid gap-3 rounded-xl border border-line p-4 md:grid-cols-[1fr_1fr_1fr_110px]">
              <input type="hidden" name="mailboxId" value={m.id} />
              <div className="md:col-span-4 flex flex-wrap items-center gap-3 text-sm"><b>{m.email}</b>
                <span className="text-xs text-muted">vandaag {sentToday[m.id] ?? 0}/{m.dailyLimit} verstuurd · inbox gelezen {m.lastSyncAt ? m.lastSyncAt.toLocaleString("nl-NL", { timeStyle: "short", dateStyle: "short" }) : "nog niet"}</span>
                <label className="ml-auto flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="active" defaultChecked={m.active} /> actief</label></div>
              <Field label="Afzendernaam" name="fromName" defaultValue={m.fromName} placeholder="Kevin" />
              <Field label="Eigenaar (loginnaam, krijgt de LinkedIn-taken)" name="owner" defaultValue={m.owner} placeholder={m.email.split("@")[0]} />
              <Field label="Handtekening (platte tekst, kort)" name="signature" textarea rows={2} defaultValue={m.signature} placeholder={"Kevin\nblablabuild"} />
              <Field label="Max per dag" name="dailyLimit" type="number" defaultValue={m.dailyLimit} />
              <div className="md:col-span-4"><Button variant="ghost">Opslaan</Button></div>
            </form>))}
            {demand > 0 && <div className={`rounded-lg px-3 py-2 text-xs ${demand > capacity ? "bg-amber-400/10 text-amber-200" : "bg-white/[0.03] text-muted"}`}>
              Actieve campagnes versturen bij volle reeksen ±<b>{demand}</b> mails per dag; de mailboxen samen mogen <b>{capacity}</b>.
              {demand > capacity ? " Opvolgingen gaan dan schuiven: verhoog de daglimiet per mailbox of verlaag het aantal nieuwe mensen per dag in een campagne." : " Dat past."}
            </div>}
            <p className="text-xs text-faint">Verzendritme: werkdagen 8:30–17:30 (NL), max 4 per kwartier per adres, opvolgingen als reply in hetzelfde gesprek. Warm adres: begin rond 60 per dag en bouw in een paar weken op naar 100–120, zolang bounces onder 2% blijven en er geen spamklachten zijn.</p>
          </div>)}
      </Card>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <Card title="Configuratie (Vercel → crm → Settings → Environment Variables)">
          <Table head={["Variabele", "Waarvoor", ""]} rows={ENV.map(([k, why]) => [<code key="k" className="text-xs">{k}</code>, <span key="w" className="text-xs text-muted">{why}</span>,
            process.env[k] || (k === "APOLLO_HOOK_FIELD_ID" && process.env.APOLLO_OPENER_FIELD_ID) || (k === "APOLLO_API_KEY" && process.env.APOLLO_KEY) ? <span key="s" className="text-good">✓</span> : <span key="s" className="text-bad">✗</span>])} />
        </Card>
        <Card title="Zo koppel je alles">
          <div className="space-y-5">{STEPS.map(([title, items]) => (
            <div key={title}><div className="mb-2 text-xs font-semibold uppercase tracking-wider text-faint">{title}</div>
              <ol className="space-y-1.5 text-sm text-muted">{items.map((t, i) => <li key={i} className="flex gap-2"><span className="text-faint">{i + 1}.</span><span>{t}</span></li>)}</ol></div>))}</div>
        </Card>
      </div>
      {/* Apollo-tabellen laden apart: de rest van de pagina wacht niet op Apollo */}
      <Suspense fallback={<div className="grid gap-6 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl border border-line bg-panel" />)}</div>}>
        <ApolloTables />
      </Suspense>
      <Card title="Suppressielijst (nooit mailen)">
        <form action={addSuppression} className="mb-4 flex items-end gap-2"><div className="flex-1"><Field label="E-mail of domein (bv. klanten, partners, concurrenten)" name="value" /></div><Button>Toevoegen</Button></form>
        <Table head={["E-mail", "Domein", "Reden", "Sinds"]} rows={supp.map((s) => [s.email ?? "–", s.domain ?? "–", s.reason, s.createdAt.toLocaleDateString("nl-NL")])} />
      </Card>
    </>
  );
}
