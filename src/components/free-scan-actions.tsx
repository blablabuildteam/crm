import { safeUrl } from "@/lib/domain";
import type { schema } from "@/db";
import { Button } from "@/components/ui";
import { freeScanStepAction, startPrescanAction } from "@/app/(app)/actions";
import { mailto, resultMail, type FreeScanPhase } from "@/lib/freescan";
import { securitycheckReady, SECURITYCHECK_URL } from "@/lib/services/vibecheck";

const link = "text-sm text-violet-300 hover:underline";
const quiet = "rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-inset ring-line hover:bg-white/[0.05]";

/** De knoppen die bij de huidige fase horen, en geen andere. Zelfde blok in het overzicht en op de bedrijfspagina. */
export function FreeScanActions({ co, phase, back }: { co: typeof schema.companies.$inferSelect; phase: FreeScanPhase; back: string }) {
  const r = co.websiteRequest!;
  const hidden = <><input type="hidden" name="companyId" value={co.id} /><input type="hidden" name="back" value={back} /></>;
  const report = co.vibeCheck?.reportUrl && <a href={safeUrl(co.vibeCheck.reportUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className={link}>Rapport ↗</a>;

  if (phase === "start") {
    if (!securitycheckReady()) return <a href={safeUrl(SECURITYCHECK_URL) ?? undefined} target="_blank" rel="noopener noreferrer" className={link}>Start in Securitycheck ↗</a>;
    return (
      <form action={startPrescanAction} className="flex flex-wrap items-center gap-3">
        {hidden}
        {!r.domainMatch && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="ownershipVerified" required /> Bevestigd dat {r.name} over {r.domain} gaat</label>}
        <Button>Scan starten</Button>
      </form>);
  }
  if (phase === "running") return co.vibeCheckRun?.scanUrl ? <a href={safeUrl(co.vibeCheckRun.scanUrl) ?? undefined} target="_blank" rel="noopener noreferrer" className={link}>Live volgen ↗</a> : null;
  if (phase === "discuss") return (
    <div className="flex flex-wrap items-center gap-3">
      <a href={mailto(resultMail(co))} className={quiet}>Mail klaarzetten</a>
      <form action={freeScanStepAction} className="flex items-center gap-2">
        {hidden}<input type="hidden" name="step" value="meeting" />
        <input type="datetime-local" name="startsAt" required aria-label="Wanneer is het gesprek?" className="rounded-lg bg-transparent px-2 py-1.5 text-sm ring-1 ring-inset ring-line [color-scheme:dark]" />
        <button className={quiet}>Gesprek vastleggen</button>
      </form>
      {report}
    </div>);
  if (phase === "planned" || phase === "decide") return (
    <div className="flex flex-wrap items-center gap-3">
      <form action={freeScanStepAction}>{hidden}<input type="hidden" name="step" value="proposal" /><Button>Voorstel gestuurd</Button></form>
      <form action={freeScanStepAction}>{hidden}<input type="hidden" name="step" value="lost" /><button className={quiet}>Valt af</button></form>
      {report}
    </div>);
  return report || null;
}
