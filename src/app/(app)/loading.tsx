/** Direct zichtbaar bij elke klik (wordt vooraf geladen), terwijl de pagina-data binnenstroomt. */
export default function Loading() {
  const bar = "animate-pulse rounded-lg bg-white/[0.05]";
  return (
    <div aria-busy="true" aria-label="Laden">
      <div className={`${bar} mb-2 h-3 w-24`} />
      <div className={`${bar} mb-8 h-8 w-64`} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl border border-line bg-panel" />)}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="h-80 animate-pulse rounded-2xl border border-line bg-panel" />
        <div className="h-80 animate-pulse rounded-2xl border border-line bg-panel" />
      </div>
    </div>
  );
}
