import Link from "next/link";
import type { ReactNode } from "react";

export const Card = ({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) => (
  <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
    {(title || right) && <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{title}</h2>{right}</div>}
    {children}
  </section>
);

export const Stat = ({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) => (
  <div className="rounded-xl border border-zinc-200 bg-white p-4">
    <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
    <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    {sub && <div className="text-xs text-zinc-500">{sub}</div>}
  </div>
);

export const Table = ({ head, rows, empty = "Nog niets hier." }: { head: string[]; rows: ReactNode[][]; empty?: string }) =>
  rows.length === 0 ? <p className="text-sm text-zinc-500">{empty}</p> : (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b text-left text-zinc-500">{head.map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-zinc-100 last:border-0">{r.map((c, j) => <td key={j} className="py-2 pr-4 align-top">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );

export const A = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="text-indigo-600 hover:underline">{children}</Link>;

export const Button = ({ children, variant = "primary" }: { children: ReactNode; variant?: "primary" | "ghost" }) => (
  <button type="submit" className={variant === "primary"
    ? "rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700"
    : "rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"}>{children}</button>
);

export const Field = ({ label, name, textarea, placeholder, defaultValue, type = "text" }: { label: string; name: string; textarea?: boolean; placeholder?: string; defaultValue?: string | number | null; type?: string }) => (
  <label className="block text-sm">
    <span className="mb-1 block text-zinc-600">{label}</span>
    {textarea
      ? <textarea name={name} placeholder={placeholder} defaultValue={defaultValue ?? undefined} rows={4} className="w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-xs" />
      : <input type={type} name={name} placeholder={placeholder} defaultValue={defaultValue ?? undefined} className="w-full rounded-lg border border-zinc-300 px-3 py-1.5" />}
  </label>
);

export const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

const stageColors: Record<string, string> = {
  sourced: "bg-zinc-100 text-zinc-700", contacted: "bg-sky-100 text-sky-800", engaged: "bg-amber-100 text-amber-800",
  positive: "bg-emerald-100 text-emerald-800", vibe_check: "bg-violet-100 text-violet-800", proposal: "bg-indigo-100 text-indigo-800",
  won: "bg-green-200 text-green-900", lost: "bg-zinc-200 text-zinc-600", do_not_contact: "bg-red-100 text-red-800",
};
export const StageBadge = ({ stage }: { stage: string }) => <span className={`rounded-full px-2 py-0.5 text-xs ${stageColors[stage] ?? ""}`}>{stage.replace("_", " ")}</span>;
