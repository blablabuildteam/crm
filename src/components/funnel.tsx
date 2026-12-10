/** Horizontale funnel: één reeks, één kleur (#8b5cf6, gevalideerd op het donkere vlak), waarden direct gelabeld. */
export function Funnel({ steps }: { steps: { label: string; value: number; hint?: string }[] }) {
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <div role="table" aria-label="Funnel: aantal contacten per fase" className="space-y-2.5">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].value : null;
        const conv = prev ? `${((s.value / prev) * 100).toFixed(prev > 0 ? 1 : 0)}%` : null;
        const w = Math.max(s.value > 0 ? 1.5 : 0, (s.value / max) * 100);
        return (
          <div role="row" key={s.label} className="group relative grid grid-cols-[110px_1fr_64px] items-center gap-3">
            <div role="rowheader" className="truncate text-xs text-muted">{s.label}</div>
            <div role="cell" className="relative h-7 rounded-md bg-white/[0.03]">
              <div className="h-full rounded-r-[4px] bg-[#8b5cf6] transition-all group-hover:brightness-110" style={{ width: `${w}%` }} />
              <span className="absolute inset-y-0 left-2 flex items-center text-xs font-semibold tabular-nums text-white mix-blend-normal" style={{ left: `calc(${w}% + 8px)` }}>
                {s.value.toLocaleString("nl-NL")}
              </span>
              <div className="pointer-events-none absolute -top-9 left-0 z-10 hidden whitespace-nowrap rounded-md border border-line bg-panel2 px-2 py-1 text-xs text-ink shadow-lg group-hover:block">
                {s.label}: <b>{s.value}</b>{conv && <> · {conv} van vorige stap</>}{s.hint && <> · {s.hint}</>}
              </div>
            </div>
            <div role="cell" className="text-right text-xs tabular-nums text-faint">{conv ?? ""}</div>
          </div>
        );
      })}
      <div className="grid grid-cols-[110px_1fr_64px] gap-3 pt-1 text-[10px] uppercase tracking-wider text-faint"><span /><span>contacten</span><span className="text-right">conversie</span></div>
    </div>
  );
}

/** Kleine inline balk voor tabellen (één kleur, waarde ernaast). */
export function InlineBar({ value, max, label }: { value: number; max: number; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 rounded-full bg-white/[0.05]"><div className="h-full rounded-full bg-[#8b5cf6]" style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} /></div>
      <span className="text-xs tabular-nums text-ink">{label}</span>
    </div>
  );
}
