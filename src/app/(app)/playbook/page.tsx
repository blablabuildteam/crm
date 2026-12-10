import { Card, PageHeader, Pill } from "@/components/ui";
import { FORMATS, RULES, OFFER, OUTREACH_GUARDRAILS } from "@/lib/playbook";
import { ANGLES, OFFERS } from "@/lib/angles";
import { TIER_INFO } from "@/lib/signals";
import { WRITING_RULES } from "@/lib/ai";

const STEPS = [
  ["1. Kies een kleine doelgroep", "Eén segment met één duidelijk probleem dat een vibe check oplost. Liever 100 bedrijven die het echt nodig hebben dan 5.000 die misschien wel. Leg de invalshoek vast op de doelgroep."],
  ["2. Source met Apollo", "Filters op de doelgroep → bedrijven + beslissers erin. Alleen geverifieerde e-mails worden ooit gemaild."],
  ["3. Research per bedrijf", "Claude haalt feiten, mogelijke triggers en disqualifiers uit de Apollo-data. Jij checkt de trigger (vacature, review, launch, groei) en vult in wat ze nu gebruiken."],
  ["4. Eén echte hook per persoon", "Naam, project, plek. Claude mag een concept schrijven, maar alleen met de feiten die er staan en binnen de 5 regels. Jij leest het hardop en keurt goed."],
  ["5. Varianten testen", "Per variant: een eerste mail + max 2 korte opvolgingen, verstuurd vanuit je eigen Gmail. Test één ding tegelijk (format, onderwerp, de vraag aan het eind). Het CRM verdeelt contacten en geeft winnende varianten geleidelijk meer volume."],
  ["6. Meet wat telt", "Stuur op positieve replies en vibe checks, niet op opens. Bounce > 2% = stoppen. Positieve reply → Slack, vibe check geboekt → Slack."],
];

export default function Playbook() {
  return (
    <>
      <PageHeader eyebrow="Methodiek" title={<>Eén goed bericht. <span className="vibe-text">De juiste persoon. Het juiste moment.</span></>}
        sub="Hoe wij de vibe check aan de man brengen. Programmatisch waar het kan, menselijk waar het telt." />

      <Card className="vibe-ring bg-gradient-to-br from-violet-600/10 via-fuchsia-600/5 to-transparent">
        <div className="grid gap-6 md:grid-cols-3">
          <div><div className="text-4xl font-semibold tabular-nums">0,27%</div><div className="mt-1 text-sm text-muted">reply rate met generieke AI-openingszinnen</div></div>
          <div><div className="vibe-text text-4xl font-semibold tabular-nums">14,5%</div><div className="mt-1 text-sm text-muted">met naam, project en plek in de eerste zin</div></div>
          <div className="text-sm text-muted">Cold email werkt weer – maar niet als blast. <b className="text-ink">AI prospect, researcht en schrijft concepten – strikt binnen de 5 regels.</b> Alleen feiten die kloppen, en elke hook wordt door een mens goedgekeurd.</div>
        </div>
      </Card>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-faint">De 5 regels</h2>
        <div className="grid gap-3 md:grid-cols-5">
          {RULES.map((r, i) => (
            <div key={r.key} className="rounded-2xl border border-line bg-panel/80 p-4">
              <div className="vibe-text text-2xl font-semibold">{i + 1}</div>
              <div className="mt-1 font-medium">{r.title}</div>
              <p className="mt-2 text-xs leading-relaxed text-muted">{r.text}</p>
            </div>))}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-faint">4 formats (variant-sjablonen)</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {Object.entries(FORMATS).filter(([k]) => k !== "custom").map(([k, f]) => (
            <Card key={k} title={f.name} right={<Pill tone="accent">{k}</Pill>}>
              <p className="text-xs text-muted">{f.when}</p>
              <div className="mt-3 rounded-xl bg-white/[0.03] p-3 font-mono text-xs text-violet-200">{f.template}</div>
              <p className="mt-3 text-sm italic text-ink">&ldquo;{f.example}&rdquo;</p>
              <p className="mt-2 text-xs text-faint">Nodig: {f.needs}</p>
            </Card>))}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-faint">De flow in dit CRM</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {STEPS.map(([t, d]) => <div key={t} className="rounded-2xl border border-line bg-panel/80 p-4"><div className="font-medium">{t}</div><p className="mt-2 text-xs leading-relaxed text-muted">{d}</p></div>)}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Varianten testen: zo doen we het">
          <ul className="space-y-2 text-sm text-muted">
            <li>· <b className="text-ink">Eén variabele per test.</b> Zelfde doelgroep, zelfde afzender, ander format óf andere vraag – niet allebei.</li>
            <li>· <b className="text-ink">Hypothese vooraf</b> opschrijven op de variant: &ldquo;De vacature-hook geeft meer positieve replies dan de 9-woorden mail.&rdquo;</li>
            <li>· <b className="text-ink">Succes = positieve reply of vibe check</b>, niet opens of clicks.</li>
            <li>· <b className="text-ink">Geduld:</b> ±150–300 verstuurd per variant; |z| &gt; 1,96 op de campagnepagina ≈ echt verschil.</li>
            <li>· <b className="text-ink">Verliezer uit, nieuwe uitdager erin.</b> Altijd één controle (de huidige winnaar) laten meedraaien.</li>
          </ul>
        </Card>
        <Card title="Wat Claude meekrijgt bij het schrijven">
          <pre className="whitespace-pre-wrap text-xs leading-relaxed text-muted">{WRITING_RULES}</pre>
          <p className="mt-3 text-xs text-faint">Aanbod: {OFFER}</p>
        </Card>
      </div>

      <Card title="Angles: welke pijn spreken we aan (één per variant)">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{Object.entries(ANGLES).map(([k, a]) => (
          <div key={k} className="rounded-xl border border-line p-4 text-sm">
            <div className="font-medium">{a.name}</div>
            <p className="mt-1 text-muted">{a.pain}</p>
            <div className="mt-2 text-xs text-faint">Voor: {a.who} · Signaal: {a.trigger}</div>
            <p className="mt-2 rounded-lg bg-white/[0.03] p-2 text-xs italic text-muted">&ldquo;{a.example}&rdquo;</p>
          </div>))}</div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Tier bepaalt de moeite (en het aanbod)">
          <ul className="space-y-2 text-sm">{Object.entries(TIER_INFO).map(([k, t]) => <li key={k}><b>{t.name}</b> <span className="text-muted">– {t.offer}</span></li>)}</ul>
          <p className="mt-3 text-xs text-faint">Score uit publieke signalen: omvang 10–200 fte, moderne app-stack, trigger, funding &lt; 12 mnd, spoofbaar domein, zelfscan gedaan. Handmatig overschrijven kan per bedrijf.</p>
          <div className="mt-4 space-y-1 text-sm">{Object.entries(OFFERS).map(([k, o]) => <div key={k}><b>{o.name}:</b> <span className="text-muted">{o.how}</span></div>)}</div>
        </Card>
        <Card title="Ritme: mail + LinkedIn">
          <ol className="space-y-1.5 text-sm text-muted">
            <li><b className="text-ink">Dag 0</b> · LinkedIn: profiel bekijken + volgen (je naam wordt bekend)</li>
            <li><b className="text-ink">Dag 1</b> · Mail 1: hook + één vraag, geen link</li>
            <li><b className="text-ink">Dag 3</b> · LinkedIn: connectieverzoek (zonder of met één zin)</li>
            <li><b className="text-ink">Dag 6</b> · Mail 2 (zelfde gesprek): één nieuw ding, bv. bewijs of {"{{scan_link}}"}</li>
            <li><b className="text-ink">Dag 8</b> · LinkedIn-DM als geconnect: andere angle, of spraakbericht</li>
            <li><b className="text-ink">Dag 12</b> · Mail 3: makkelijke uitweg (&ldquo;speelt niet? dan laat ik je met rust&rdquo;)</li>
          </ol>
          <p className="mt-3 text-xs text-faint">LinkedIn doen we half-handmatig via Vandaag (tekst klaar, jij klikt): automatiseringstools schenden de regels van LinkedIn en riskeren je profiel. Een reply op welk kanaal ook, of een zelfscan, stopt de reeks.</p>
        </Card>
      </div>

      <Card title="Grenzen: wat we in koude outreach wel en niet doen">
        <ul className="space-y-1.5 text-sm text-muted">{OUTREACH_GUARDRAILS.map((g) => <li key={g}>· {g}</li>)}</ul>
      </Card>

      <Card title="Bezorging & spelregels">
        <div className="grid gap-4 text-sm text-muted md:grid-cols-3">
          <div><b className="text-ink">Eerst je eigen DNS op orde</b>: SPF met Google Workspace, DKIM aan, DMARC. Wie security verkoopt en zelf spoofbaar is, valt door de mand. Max 20–30 koude mails per adres per dag.</div>
          <div><b className="text-ink">Platte tekst</b>, geen afbeeldingen, 0 links in mail 1, open tracking liever uit. Altijd een makkelijke uitweg (&ldquo;zeg het als het niet relevant is&rdquo;).</div>
          <div><b className="text-ink">AVG/Telecomwet:</b> persoonlijke zakelijke adressen zijn streng gereguleerd in NL. Grondslag vastleggen, suppressielijst heilig, één keer juridisch laten checken.</div>
        </div>
      </Card>
    </>
  );
}
