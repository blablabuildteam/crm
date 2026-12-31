import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { Card, PageHeader, Pill, Stat, pct } from "@/components/ui";
import { Learning } from "./learning";
import { insightRows, isWarm, DIMENSIONS, groupBy, verdict, MIN_N, type Group } from "@/lib/insights";

export const dynamic = "force-dynamic";
/** Acties op deze pagina roepen Claude, Apollo of Securitycheck aan: ruim de tijd geven. */
export const maxDuration = 120;

const PERIODS: [string, string][] = [["30", "30 dagen"], ["90", "90 dagen"], ["0", "Alles"]];

/** Percentage met een dunne balk; het vlak eromheen is de onzekerheid (90%-interval). */
function Rate({ g, max }: { g: Group; max: number }) {
  const w = (x: number) => `${Math.min(100, (x / max) * 100)}%`;
  return (
    <div className="flex items-center gap-3">
      <span className="w-12 text-right tabular-nums">{pct(g.warm, g.n)}</span>
      <div className="relative h-2 w-40 rounded-full bg-white/[0.04]" title={`90% zeker tussen ${(g.lo * 100).toFixed(1)}% en ${(g.hi * 100).toFixed(1)}%`}>
        <div className="absolute inset-y-0 rounded-full bg-white/[0.10]" style={{ left: w(g.lo), width: `calc(${w(g.hi)} - ${w(g.lo)})` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-violet-400" style={{ width: w(g.warm / (g.n || 1)) }} />
      </div>
    </div>
  );
}

export default async function Insights({ searchParams }: PageProps<"/insights">) {
  const sp = await searchParams;
  const days = typeof sp.periode === "string" ? Number(sp.periode) : 90;
  const campaignId = typeof sp.campagne === "string" && sp.campagne ? sp.campagne : undefined;
  const tier = typeof sp.tier === "string" && sp.tier ? sp.tier : undefined;
  const [rows, campaigns] = await Promise.all([
    insightRows({ days: days || undefined, campaignId, tier }),
    db().select({ id: schema.campaigns.id, name: schema.campaigns.name }).from(schema.campaigns).orderBy(desc(schema.campaigns.createdAt)),
  ]);
  const warm = rows.filter(isWarm).length;

  return (
    <>
      <PageHeader eyebrow="Outreach" title="Wat werkt" sub="Alle campagnes bij elkaar, per keuze die je test. Warm = positieve reply, geboekt gesprek of gedane zelfscan." />
      <Learning message={typeof sp.leren === "string" ? sp.leren : undefined} />
      <form className="flex flex-wrap items-end gap-3 text-sm">
        <label className="block"><span className="mb-1 block text-xs text-muted">Periode</span>
          <select name="periode" defaultValue={String(days)} className="rounded-lg px-3 py-2">{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-xs text-muted">Campagne</span>
          <select name="campagne" defaultValue={campaignId ?? ""} className="rounded-lg px-3 py-2"><option value="">Alle campagnes</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="block"><span className="mb-1 block text-xs text-muted">Tier</span>
          <select name="tier" defaultValue={tier ?? ""} className="rounded-lg px-3 py-2"><option value="">Alle tiers</option>{["A", "B", "C"].map((t) => <option key={t} value={t}>Tier {t}</option>)}</select></label>
        <button className="rounded-lg bg-white/[0.06] px-3 py-2 text-xs font-medium hover:bg-white/[0.1]">Toon</button>
      </form>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat hero label="Benaderd" value={rows.length} sub="personen met minstens één mail" />
        <Stat label="Reply rate" value={pct(rows.filter((r) => r.replied).length, rows.length)} />
        <Stat label="Warm" value={pct(warm, rows.length)} sub={`${warm} personen`} />
        <Stat label="Gesprekken" value={rows.filter((r) => r.meeting).length} sub={`bounce ${pct(rows.filter((r) => r.bounced).length, rows.length)}`} />
      </div>

      {rows.length === 0 ? (
        <Card><p className="text-sm text-muted">Nog geen verstuurde mails in deze periode. Zodra campagnes lopen, zie je hier per keuze wat beter werkt.</p></Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">{DIMENSIONS.map((dim) => {
          const groups = groupBy(rows, dim.of);
          if (groups.length < 2 && dim.key !== "link") return null;
          const v = verdict(groups);
          const max = Math.max(0.05, ...groups.map((g) => g.hi));
          return (
            <Card key={dim.key} title={dim.name} right={<Pill tone={v.tone}>{v.tone === "good" ? "Winnaar" : v.tone === "warn" ? "Trend" : "Open"}</Pill>}>
              <p className="mb-3 text-xs text-faint">{dim.why} {v.text}</p>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-wider text-faint">
                  <th className="pb-2 font-medium">Groep</th><th className="pb-2 text-right font-medium">Benaderd</th><th className="pb-2 text-right font-medium">Reply</th>
                  <th className="pb-2 pl-4 font-medium">Warm</th><th className="pb-2 text-right font-medium">Gesprek</th><th className="pb-2 text-right font-medium">Afhaak</th>
                </tr></thead>
                <tbody>{groups.map((g) => (
                  <tr key={g.label} className={`border-t border-line ${g.n < MIN_N ? "text-muted" : ""}`}>
                    <td className="py-2 pr-2">{g.label}{g.n < MIN_N && <div className="text-[11px] text-faint">nog {MIN_N - g.n} nodig</div>}</td>
                    <td className="py-2 text-right tabular-nums">{g.n}</td>
                    <td className="py-2 text-right tabular-nums">{pct(g.replied, g.n)}</td>
                    <td className="py-2 pl-4"><Rate g={g} max={max} /></td>
                    <td className="py-2 text-right tabular-nums">{g.meeting}</td>
                    <td className="py-2 text-right tabular-nums">{pct(g.negative, g.n)}</td>
                  </tr>))}</tbody>
              </table>
            </Card>);
        })}</div>
      )}
      <p className="text-xs text-faint">Zo test je goed: verander per variant één ding (zie &quot;Wat test je?&quot; bij de variant) en laat beide versies tegelijk lopen. Vanaf {MIN_N} benaderd per groep zegt een verschil iets; bij 2–5% warm heb je vaak 100+ per groep nodig. Het grijze vlak rond de balk is de onzekerheid.</p>
    </>
  );
}
