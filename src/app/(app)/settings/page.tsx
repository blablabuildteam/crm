import { Suspense } from "react";
import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { Card, Table, Button, Field } from "@/components/ui";
import { addSuppression, removeSuppression, resolveStuckSend, updateMailbox } from "../actions";
import { sentTodayByMailbox, stuckSends } from "@/lib/services/mail";
import { crmUrl } from "@/lib/slack";
import { authSecretWeak } from "@/lib/session";

export const dynamic = "force-dynamic";

const ENV: [string, string][] = [
  ["DATABASE_URL", "Neon, automatisch via Vercel"],
  ["APOLLO_KEY", "Sourcen en verrijken (Apollo master key)"],
  ["GOOGLE_CLIENT_ID", "Gmail koppelen (Google Cloud OAuth-client)"],
  ["GOOGLE_CLIENT_SECRET", "Gmail koppelen"],
  ["AUTH_SECRET", "Ondertekent de login en versleutelt het Gmail-token (min. 16 tekens). Verplicht"],
  ["APP_URL", "Vaste URL voor de Google-koppeling"],
  ["SCAN_URL", "Basis van de persoonlijke zelfscan-link ({{scan_link}} = SCAN_URL?ref=code). Standaard blablabuild.com/vibe-check"],
  ["APOLLO_EMAIL_ACCOUNT_ID", "Alleen als je via Apollo-sequences verstuurt"],
  ["APOLLO_HOOK_FIELD_ID", "ID van custom field vibe_hook (tabel hieronder)"],
  ["ANTHROPIC_API_KEY", "Research, AI-concepten, concept-check, reply-labels"],
  ["SLACK_WEBHOOK_ACQUISITIE", "Positieve replies + hete leads"],
  ["SLACK_WEBHOOK_VIBECHECK", "Geboekte vibe checks"],
  ["CRON_SECRET", "Beveiligt de cron-jobs (zonder deze draait er niets)"],
  ["WEBHOOK_SECRET", "Webhooks: website-aanvragen, replies, boekingen, zelfscan. Zelfde waarde als CRM_WEBHOOK_SECRET in het websiteproject"],
  ["SECURITYCHECK_SECRET", "Vibe Check-scans starten en rapporten ontvangen (zelfde waarde als in Securitycheck)"],
  ["CRM_USERS", "Logins: naam:wachtwoord,naam2:wachtwoord2 (per persoon een eigen login)"],
  ["CRM_USER", "Login (één gedeelde, als CRM_USERS leeg is)"], ["CRM_PASSWORD", "Login (één gedeelde)"],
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
    "Apollo → Settings → Integrations → API → Create new key. Kies 'Master key' (nodig voor sequences en contacten). Zet hem in Vercel als APOLLO_KEY.",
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

const REASON: Record<string, string> = {
  customer: "klant", partner: "partner", competitor: "concurrent", manual: "handmatig", unsubscribe: "afgemeld", bounce: "bounce", complaint: "spamklacht",
};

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
  const [mbs, sent, supp, stuck] = await Promise.all([
    db().select().from(schema.mailboxes).orderBy(schema.mailboxes.createdAt),
    sentTodayByMailbox(),
    db().select().from(schema.suppressions).orderBy(desc(schema.suppressions.createdAt)).limit(200),
    stuckSends(),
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
      {typeof sp.gmail_error === "string" && <div className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">Gmail koppelen mislukte: {sp.gmail_error.slice(0, 200)}</div>}
      {authSecretWeak() && <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">⚠︎ AUTH_SECRET is korter dan 32 tekens: de login is dan makkelijker te kraken. Zet in Vercel een nieuwe lange waarde (bv. via <code>openssl rand -base64 48</code>). Let op: daarna moet iedereen opnieuw inloggen en moet je Gmail opnieuw koppelen.</div>}
      {stuck.length > 0 && <Card title={`⚠︎ ${stuck.length} verzending${stuck.length === 1 ? "" : "en"} controleren`}>
        <p className="mb-3 text-sm text-muted">Bij deze mensen ging er iets mis rond het versturen. Om nooit dubbel te mailen, probeert het CRM het niet vanzelf opnieuw. Kijk in Gmail → Verzonden of de mail weg is en kies.</p>
        <Table head={["Contact", "Wat er gebeurde", ""]} rows={stuck.map(({ e, c }) => [
          <a key="c" href={`/people/${c.id}`} className="underline-offset-2 hover:underline">{[c.firstName, c.lastName].filter(Boolean).join(" ")} · {c.email}</a>,
          <span key="e" className="text-xs text-muted">{e.error ?? "verzending gestart, niet afgerond"}</span>,
          <div key="a" className="flex gap-2">
            <form action={resolveStuckSend}><input type="hidden" name="enrollmentId" value={e.id} /><input type="hidden" name="outcome" value="sent" /><Button variant="ghost">Is verstuurd</Button></form>
            <form action={resolveStuckSend}><input type="hidden" name="enrollmentId" value={e.id} /><input type="hidden" name="outcome" value="retry" /><Button variant="ghost" confirm="Zeker weten dat hij NIET in Gmail → Verzonden staat? Dan gaat hij opnieuw de deur uit.">Niet verstuurd: opnieuw</Button></form>
          </div>])} />
      </Card>}
      <Card title="Gmail – versturen vanuit je eigen adres" right={process.env.GOOGLE_CLIENT_ID
        ? <a href="/api/google/auth" className="vibe-bg rounded-lg px-3.5 py-2 text-sm font-semibold text-white">{mbs.length ? "+ Nog een adres koppelen" : "Koppel Gmail"}</a>
        : <span className="text-xs text-warn">Eerst GOOGLE_CLIENT_ID/SECRET instellen (zie hieronder)</span>}>
        {mbs.length === 0 ? <p className="text-sm text-muted">Nog geen adres gekoppeld. Het CRM verstuurt dan vanuit je eigen Gmail: mails staan gewoon in je Verzonden, replies komen in hetzelfde gesprek, en het CRM leest ze uit (Claude labelt, positief → Slack).</p> : (
          <div className="space-y-4">{mbs.map((m) => (
            <form key={m.id} action={updateMailbox} className="grid gap-3 rounded-xl border border-line p-4 md:grid-cols-[1fr_1fr_1fr_110px]">
              <input type="hidden" name="mailboxId" value={m.id} />
              <div className="md:col-span-4 flex flex-wrap items-center gap-3 text-sm"><b>{m.email}</b>
                <span className="text-xs text-muted">vandaag {sentToday[m.id] ?? 0}/{m.dailyLimit} verstuurd · inbox gelezen {m.lastSyncAt ? m.lastSyncAt.toLocaleString("nl-NL", { timeStyle: "short", dateStyle: "short", timeZone: "Europe/Amsterdam" }) : "nog niet"}</span>
                {!m.active && <span className="rounded-full bg-amber-400/10 px-2 py-0.5 text-xs text-amber-200">op pauze</span>}
                <label className="ml-auto flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="active" defaultChecked={m.active} /> actief</label></div>
              <Field label="Afzendernaam" name="fromName" defaultValue={m.fromName} placeholder="Kevin" />
              <Field label="Eigenaar (loginnaam, krijgt de LinkedIn-taken)" name="owner" defaultValue={m.owner} placeholder={m.email.split("@")[0]} />
              <Field label="Handtekening (platte tekst, kort)" name="signature" textarea rows={2} defaultValue={m.signature} placeholder={"Kevin\nblablabuild"} />
              <Field label="Max per dag" name="dailyLimit" type="number" defaultValue={m.dailyLimit} />
              {m.lastError && <div className="md:col-span-4 rounded-lg bg-red-400/10 px-3 py-2 text-xs text-red-200">⚠︎ {m.lastError}{m.lastErrorAt ? ` (${m.lastErrorAt.toLocaleString("nl-NL", { timeStyle: "short", dateStyle: "short", timeZone: "Europe/Amsterdam" })})` : ""}. Zolang de inbox niet gelezen kan worden, verstuurt dit adres niets.</div>}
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
            process.env[k] || (k === "APOLLO_HOOK_FIELD_ID" && process.env.APOLLO_OPENER_FIELD_ID) || (k === "APOLLO_KEY" && process.env.APOLLO_API_KEY) ? <span key="s" className="text-good">✓</span> : <span key="s" className="text-bad">✗</span>])} />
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
      <div id="suppressie" />
      <Card title="Suppressielijst (nooit mailen)">
        {sp.suppressie === "ongeldig" && <p className="mb-3 rounded-lg bg-red-400/10 px-3 py-2 text-sm text-red-200">Dat is geen geldig e-mailadres of domein. Voorbeeld: jan@acme.nl of acme.nl.</p>}
        {typeof sp.suppressie === "string" && sp.suppressie !== "ongeldig" && <p className="mb-3 rounded-lg bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">✓ {sp.suppressie.slice(0, 120)} staat op de lijst. Lopende reeksen naar dit adres of domein zijn gestopt.</p>}
        <form action={addSuppression} className="mb-4 grid items-end gap-2 md:grid-cols-[1fr_220px_auto]">
          <Field label="E-mail of domein (www. en https:// mogen erbij, het CRM haalt ze weg)" name="value" placeholder="acme.nl of jan@acme.nl" />
          <label className="block text-xs text-muted"><span className="mb-1 block">Reden</span>
            <select name="reason" className="w-full rounded-lg px-3 py-2 text-sm" defaultValue="customer">
              <option value="customer">bestaande klant</option><option value="partner">partner</option><option value="competitor">concurrent</option><option value="manual">anders</option>
            </select></label>
          <Button>Toevoegen</Button>
        </form>
        <Table head={["E-mail", "Domein", "Reden", "Sinds", ""]} rows={supp.map((s) => [s.email ?? "–", s.domain ?? "–", REASON[s.reason] ?? s.reason, s.createdAt.toLocaleDateString("nl-NL"),
          ["customer", "partner", "competitor", "manual"].includes(s.reason)
            ? <form key="x" action={removeSuppression}><input type="hidden" name="id" value={s.id} /><button className="text-xs text-faint hover:text-bad" title="Van de lijst halen">verwijderen</button></form>
            : <span key="x" className="text-xs text-faint" title="Afmeldingen, bounces en klachten blijven altijd staan">vast</span>])} />
      </Card>
    </>
  );
}
