import Link from "next/link";
import { coachSteps } from "@/lib/coach";

/** "Wat nu?": de eerstvolgende stappen op basis van de echte stand van zaken. */
export async function Coach() {
  const steps = await coachSteps();
  const open = steps.filter((s) => !s.done);
  const setupLeft = open.filter((s) => s.phase === "Inrichten").length;
  if (!open.length) return null;
  const done = steps.length - open.length;
  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold">Wat nu?</h2>
        <span className="text-xs text-faint">{setupLeft ? `Inrichten: nog ${setupLeft} stap${setupLeft === 1 ? "" : "pen"}` : `${done}/${steps.length} op orde`}</span>
      </div>
      <ol className="space-y-2">{open.slice(0, 4).map((s, i) => (
        <li key={s.key} className={`flex items-start gap-3 rounded-xl px-3 py-2.5 ${i === 0 ? "bg-white/[0.05] ring-1 ring-inset ring-violet-400/40" : ""}`}>
          <span className="mt-0.5 text-xs text-faint">{s.phase}</span>
          <div className="flex-1"><div className="text-sm font-medium">{s.title}</div><div className="text-xs text-muted">{s.why}</div></div>
          <Link href={s.href} className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-white/[0.06]">{s.cta} →</Link>
        </li>))}</ol>
      {open.length > 4 && <p className="mt-2 text-xs text-faint">+ {open.length - 4} daarna</p>}
    </section>
  );
}
