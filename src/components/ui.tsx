import Link from "next/link";
import type { ReactNode } from "react";

export const PageHeader = ({ title, sub, right, eyebrow }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; eyebrow?: string }) => (
  <div className="flex flex-wrap items-end justify-between gap-4">
    <div>
      {eyebrow && <div className="mb-1 text-[11px] font-medium uppercase tracking-[0.2em] text-faint">{eyebrow}</div>}
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </div>
    {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
  </div>
);

export const Card = ({ title, children, right, className = "", pad = true }: { title?: ReactNode; children: ReactNode; right?: ReactNode; className?: string; pad?: boolean }) => (
  <section className={`rounded-2xl border border-line bg-panel/80 ${pad ? "p-5" : ""} ${className}`}>
    {(title || right) && <div className={`flex items-center justify-between gap-3 ${pad ? "mb-4" : "px-5 pb-3 pt-5"}`}><h2 className="text-sm font-semibold tracking-tight">{title}</h2>{right}</div>}
    {children}
  </section>
);

export const Stat = ({ label, value, sub, hero }: { label: string; value: ReactNode; sub?: ReactNode; hero?: boolean }) => (
  <div className={`rounded-2xl border border-line p-4 ${hero ? "vibe-ring bg-gradient-to-br from-violet-600/15 via-fuchsia-600/10 to-orange-500/10" : "bg-panel/80"}`}>
    <div className="text-[11px] font-medium uppercase tracking-wider text-faint">{label}</div>
    <div className={`mt-2 font-semibold tabular-nums tracking-tight ${hero ? "text-4xl" : "text-2xl"}`}>{value}</div>
    {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
  </div>
);

export const Table = ({ head, rows, empty = "Nog niets hier." }: { head: ReactNode[]; rows: ReactNode[][]; empty?: ReactNode }) =>
  rows.length === 0 ? <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-faint">{empty}</div> : (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-[11px] uppercase tracking-wider text-faint">{head.map((h, i) => <th key={i} className="whitespace-nowrap px-1 py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line transition hover:bg-white/[0.02]">{r.map((c, j) => <td key={j} className="px-1 py-2.5 pr-4 align-top">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );

export const A = ({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) =>
  <Link href={href} className={`font-medium text-ink decoration-accent/60 underline-offset-4 hover:underline ${className}`}>{children}</Link>;

export const Button = ({ children, variant = "primary", name, value }: { children: ReactNode; variant?: "primary" | "ghost" | "vibe"; name?: string; value?: string }) => (
  <button type="submit" name={name} value={value} className={{
    primary: "rounded-lg bg-ink px-3.5 py-2 text-sm font-medium text-bg transition hover:bg-white",
    ghost: "rounded-lg border border-line bg-white/[0.02] px-3.5 py-2 text-sm text-ink transition hover:bg-white/[0.06]",
    vibe: "vibe-bg rounded-lg px-3.5 py-2 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgba(192,38,211,.7)] transition hover:brightness-110",
  }[variant]}>{children}</button>
);

export const Field = ({ label, name, textarea, placeholder, defaultValue, type = "text", hint, rows = 4, mono }: { label: string; name: string; textarea?: boolean; placeholder?: string; defaultValue?: string | number | null; type?: string; hint?: ReactNode; rows?: number; mono?: boolean }) => (
  <label className="block text-sm">
    <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
    {textarea
      ? <textarea name={name} placeholder={placeholder} defaultValue={defaultValue ?? undefined} rows={rows} className={`w-full rounded-lg px-3 py-2 ${mono ? "font-mono text-xs" : "text-sm"}`} />
      : <input type={type} name={name} placeholder={placeholder} defaultValue={defaultValue ?? undefined} className="w-full rounded-lg px-3 py-2" />}
    {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
  </label>
);

export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

const stageStyle: Record<string, string> = {
  sourced: "bg-white/5 text-muted ring-white/10",
  contacted: "bg-sky-400/10 text-sky-300 ring-sky-400/20",
  engaged: "bg-amber-400/10 text-amber-300 ring-amber-400/20",
  positive: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/20",
  vibe_check: "bg-fuchsia-400/10 text-fuchsia-300 ring-fuchsia-400/25",
  proposal: "bg-violet-400/10 text-violet-300 ring-violet-400/20",
  won: "bg-emerald-400/20 text-emerald-200 ring-emerald-400/30",
  lost: "bg-white/5 text-faint ring-white/10",
  do_not_contact: "bg-red-400/10 text-red-300 ring-red-400/20",
};
export const STAGE_LABEL: Record<string, string> = {
  sourced: "Gesourcet", contacted: "Benaderd", engaged: "Engaged", positive: "Positief", vibe_check: "Vibe check",
  proposal: "Voorstel", won: "Gewonnen", lost: "Verloren", do_not_contact: "Niet mailen",
};
export const StageBadge = ({ stage }: { stage: string }) =>
  <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${stageStyle[stage] ?? ""}`}>{STAGE_LABEL[stage] ?? stage}</span>;

export const Pill = ({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "bad" | "accent" }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${{
    neutral: "bg-white/5 text-muted ring-white/10", good: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/20",
    warn: "bg-amber-400/10 text-amber-300 ring-amber-400/20", bad: "bg-red-400/10 text-red-300 ring-red-400/20",
    accent: "bg-violet-400/10 text-violet-300 ring-violet-400/25",
  }[tone]}`}>{children}</span>
);

export const Avatar = ({ name, src, size = 9 }: { name: string; src?: string | null; size?: number }) => {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "?";
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const cls = `grid shrink-0 place-items-center overflow-hidden rounded-full text-xs font-semibold text-white`;
  const style = { width: size * 4, height: size * 4, background: `linear-gradient(135deg, hsl(${hue} 60% 45%), hsl(${(hue + 50) % 360} 65% 40%))` };
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" className={cls} style={style} /> : <div className={cls} style={style}>{initials}</div>;
};

export const KV = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
    {items.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
      <div key={k} className="contents"><dt className="text-faint">{k}</dt><dd className="min-w-0 break-words text-ink">{v}</dd></div>
    ))}
  </dl>
);

export const ago = (d: Date) => {
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "net";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} u`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d`;
  return d.toLocaleDateString("nl-NL", { day: "numeric", month: "short" });
};
