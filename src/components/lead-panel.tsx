import { schema } from "@/db";
import { Button, KV, Pill } from "@/components/ui";
import { startPrescanAction } from "@/app/(app)/actions";
import { clickId } from "@/lib/attribution";
import { human, nextStep, scannedAfter } from "@/lib/requests";
import { securitycheckReady, SECURITYCHECK_URL } from "@/lib/services/vibecheck";

const when = (iso: string) => new Date(iso).toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" });

/** Bovenaan de bedrijfspagina: wie vroeg wat aan, waar kwam diegene vandaan, waar staan we en wat is de volgende stap. */
export function LeadPanel({ co, met }: { co: typeof schema.companies.$inferSelect; met: boolean }) {
  const r = co.websiteRequest!;
  const prescan = r.kind === "prescan";
  const scanned = scannedAfter(co, r);
  const talked = met || ["vibe_check", "proposal", "won"].includes(co.stage);
  const steps: [string, boolean][] = [
    ["Aangevraagd", true],
    ...(prescan ? [["Pre-scan", scanned] as [string, boolean]] : []),
    ["Gesprek", talked],
    ["Voorstel", ["proposal", "won"].includes(co.stage)],
    ["Gewonnen", co.stage === "won"],
  ];
  // Een stap die nog open staat terwijl een latere al klaar is, is overgeslagen.
  const last = steps.findLastIndex(([, done]) => done);
  const current = last + 1;
  const a = r.attribution;
  const click = clickId(a);
  const canStart = prescan && r.consentAt && !scanned && !co.vibeCheckRun && !["won", "lost", "do_not_contact"].includes(co.stage);

  return (
    <section className="vibe-ring rounded-2xl bg-panel p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Pill tone="accent">{prescan ? "Pre-scan" : "Verkenningsgesprek"}</Pill> aangevraagd op {when(r.at)}
          </div>
          <p className="mt-2 text-lg font-semibold tracking-tight">{nextStep(co, met)}</p>
        </div>
        <a href={`mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(prescan ? `Je pre-scan van ${r.domain}` : "Je aanvraag bij blablabuild")}`}
          className="rounded-lg px-3.5 py-2 text-sm font-medium ring-1 ring-inset ring-line hover:bg-white/[0.05]">Mail {r.name.split(" ")[0]}</a>
      </div>

      <ol className="mt-5 flex flex-wrap gap-x-2 gap-y-2 text-xs">
        {steps.map(([label, done], i) => (
          <li key={label} aria-current={i === current ? "step" : undefined}
            className={`min-w-24 flex-1 border-t-2 pt-2 ${done ? "border-emerald-400/70 text-ink" : i === current ? "border-violet-400 text-ink" : "border-line text-faint"}`}>
            {done && "✓ "}{label}{!done && i < last && " (overgeslagen)"}
          </li>))}
      </ol>

      {canStart && (securitycheckReady() ? (
        <form action={startPrescanAction} className="mt-5 flex flex-wrap items-center gap-4">
          <input type="hidden" name="companyId" value={co.id} /><input type="hidden" name="back" value={`/companies/${co.id}`} />
          {!r.domainMatch && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="ownershipVerified" required /> Ik heb bevestigd dat {r.name} over {r.domain} gaat</label>}
          <Button>Pre-scan starten</Button>
        </form>
      ) : <p className="mt-5 text-xs text-muted">Starten vanuit het CRM kan zodra de koppeling met Securitycheck aan staat. Tot dan: <a href={SECURITYCHECK_URL} target="_blank" className="text-violet-300 hover:underline">start de scan in Securitycheck ↗</a></p>)}

      <div className="mt-6 grid gap-6 border-t border-line pt-5 md:grid-cols-3">
        <div>
          <h3 className="mb-2.5 text-xs font-medium text-muted">Wie</h3>
          <KV items={[["Naam", r.name], ["Functie", r.role], ["E-mail", r.email], ["Domein", r.domain && <>{r.domain}{prescan && <span className="ml-2">{r.domainMatch ? <Pill tone="good">hoort bij e-mail</Pill> : r.ownershipVerifiedBy ? <Pill tone="good">bevestigd</Pill> : <Pill tone="warn">nog checken</Pill>}</span>}</>]]} />
        </div>
        <div>
          <h3 className="mb-2.5 text-xs font-medium text-muted">Wat</h3>
          <KV items={[["Gebouwd met", human(r.built)], ["Fase app", human(r.stage)], ["Gegevens", human(r.data)], ["Risico", r.risk && <Pill tone={r.risk === "high" ? "bad" : r.risk === "mid" ? "warn" : "neutral"}>{human(r.risk)}</Pill>],
            ["Toestemming", r.consentAt && `${when(r.consentAt)}, versie ${r.consentVersion ?? "onbekend"}`]]} />
          {r.message && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-white/[0.04] p-3 text-sm">{r.message}</p>}
          {!r.message && !r.built && !r.consentAt && <p className="text-sm text-faint">Geen extra toelichting.</p>}
        </div>
        <div>
          <h3 className="mb-2.5 text-xs font-medium text-muted">Waar vandaan</h3>
          {!a ? <p className="text-sm text-faint">{r.ref ? "Via een persoonlijke link uit de outreach." : "Rechtstreeks via de website."}</p> : <>
            <KV items={[["Bron", click ? "Google Ads" : a.utmSource], ["Campagne", a.utmCampaign], ["Zoekterm", a.utmTerm], ["Advertentie", a.utmContent], ["Pagina", a.landingPage]]} />
            {click && <details className="mt-3 text-xs text-muted"><summary className="cursor-pointer">Google Click ID · {a.adConsent ? "mag terug naar Google" : "niet terugsturen, geen toestemming"}</summary><code className="mt-1 block break-all text-faint">{click}</code></details>}
          </>}
        </div>
      </div>
    </section>
  );
}
