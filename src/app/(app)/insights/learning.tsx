import { Card, Pill, Button } from "@/components/ui";
import { openLearnings, recentLearnings, reasonCounts, MIN_REACHED } from "@/lib/services/learn";
import { applyLearningAction, dismissLearning, runLearningNow } from "../actions";

const REASONS: Record<string, string> = {
  timing: "Nu niet / te druk", budget: "Geen budget", already_covered: "Hebben al iets (pentest, partner, eigen team)",
  no_need: "Denken dat het niet nodig is", not_relevant: "Past niet (geen eigen app)", trust: "Wantrouwen / voelt als spam",
};

/** Het lerende deel: open voorstellen, het laatste leerrapport, vangrails en waarom mensen nee zeggen. */
export async function Learning({ message }: { message?: string }) {
  const [open, recent, reasons] = await Promise.all([openLearnings(), recentLearnings(15), reasonCounts()]);
  const report = recent.find((l) => l.kind === "insight");
  const guards = recent.filter((l) => l.kind === "guardrail").slice(0, 3);
  const totalReasons = reasons.reduce((a, r) => a + r.n, 0);
  return (
    <div id="leren" className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card title="Voorstellen om te testen" right={<form action={runLearningNow}><Button variant="ghost">🧠 Nu analyseren</Button></form>}>
          {message && <p className="mb-3 rounded-lg border border-line px-3 py-2 text-sm">{message === "klaar" ? "✓ Leerrapport klaar." : message}</p>}
          {!open.length && <p className="text-sm text-muted">Geen open voorstellen. Elke maandag analyseert Claude de resultaten (vanaf {MIN_REACHED} bereikte mensen) en stelt hier tests voor. Elke test verandert één ding, zodat je leert wat het verschil maakt. Jij keurt goed; daarna verdeelt het CRM het volume vanzelf naar wat beter werkt.</p>}
          <div className="space-y-4">{open.map((l) => (
            <div key={l.id} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-center gap-2"><b>{l.title}</b>
                <Pill tone={l.action?.type === "pause_variant" ? "neutral" : "accent"}>{l.action?.type === "pause_variant" ? "variant pauzeren" : "nieuwe testvariant"}</Pill></div>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">{l.detail}</p>
              {l.evidence && <p className="mt-1 text-xs text-faint">Bewijs: {l.evidence}</p>}
              {l.action?.type === "new_variant" && <div className="mt-3 rounded-lg bg-white/[0.03] p-3 text-sm ring-1 ring-inset ring-line">
                <div className="text-xs text-faint">Test: {l.action.testedVariable} · {l.action.hypothesis}</div>
                <div className="mt-2"><span className="text-faint">Onderwerp:</span> {l.action.subject}</div>
                <p className="mt-1 whitespace-pre-line">{l.action.body}</p></div>}
              <div className="mt-3 flex gap-2">
                <form action={applyLearningAction}><input type="hidden" name="id" value={l.id} /><Button>{l.action?.type === "pause_variant" ? "Pauzeren" : "Variant aanmaken"}</Button></form>
                <form action={dismissLearning}><input type="hidden" name="id" value={l.id} /><Button variant="ghost">Niet doen</Button></form>
              </div>
            </div>))}</div>
        </Card>
        {report && <Card title="Laatste leerrapport" right={<span className="text-xs text-faint">{report.createdAt.toLocaleDateString("nl-NL")}</span>}>
          <p className="text-sm">{report.detail}</p>
          {report.evidence && <p className="mt-3 whitespace-pre-line text-sm text-muted">{report.evidence}</p>}
        </Card>}
      </div>
      <div className="space-y-6">
        <Card title="Waarom nee?" right={<span className="text-xs text-faint">90 dagen · {totalReasons} replies</span>}>
          {!totalReasons ? <p className="text-sm text-muted">Nog geen afwijzingen. Claude leest elke reply en noteert de reden, zodat je ziet welk bezwaar je tekst moet tackelen.</p>
            : <ul className="space-y-2 text-sm">{[...reasons].sort((a, b) => b.n - a.n).map((r) => (
              <li key={r.reason} className="flex items-center justify-between gap-3"><span>{REASONS[r.reason ?? ""] ?? r.reason}</span><span className="tabular-nums text-muted">{r.n}</span></li>))}</ul>}
        </Card>
        <Card title="Vangrails">
          <p className="text-sm text-muted">Het CRM pauzeert vanzelf een mailbox bij &gt; 4% bounces, en een variant bij &gt; 2% afmeldingen of 2 spamklachten (vanaf 40 verstuurd, 14 dagen). Je krijgt dan een Slack-bericht.</p>
          {guards.map((g) => <p key={g.id} className="mt-2 text-sm">⛔ {g.title} <span className="text-xs text-faint">{g.createdAt.toLocaleDateString("nl-NL")}</span></p>)}
        </Card>
      </div>
    </div>
  );
}
