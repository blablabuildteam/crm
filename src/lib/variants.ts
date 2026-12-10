/**
 * Variantkeuze via Thompson sampling op positieve-reply-ratio:
 * nieuwe varianten krijgen eerlijk volume, winnaars krijgen geleidelijk meer.
 * Zet ALLOCATION=even voor een strikt gelijke A/B-verdeling.
 */
export type VariantStats = { id: string; sent: number; positives: number };

function gammaSample(k: number): number {
  // Marsaglia-Tsang, k >= 1 (we tellen altijd +1 op)
  const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do {
      const u1 = Math.random(), u2 = Math.random();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
const betaSample = (a: number, b: number) => { const x = gammaSample(a); return x / (x + gammaSample(b)); };

export function pickVariant(stats: VariantStats[], mode = process.env.ALLOCATION ?? "thompson"): string {
  if (!stats.length) throw new Error("Geen actieve varianten");
  if (mode === "even") return stats.reduce((a, b) => (b.sent < a.sent ? b : a)).id;
  let best = stats[0].id, bestScore = -1;
  for (const s of stats) {
    const score = betaSample(1 + s.positives, 1 + Math.max(0, s.sent - s.positives));
    if (score > bestScore) { bestScore = score; best = s.id; }
  }
  return best;
}
