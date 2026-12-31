"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

const STYLES = {
  primary: "rounded-lg bg-ink px-3.5 py-2 text-sm font-medium text-bg transition hover:bg-white",
  ghost: "rounded-lg border border-line bg-white/[0.02] px-3.5 py-2 text-sm text-ink transition hover:bg-white/[0.06]",
  vibe: "vibe-bg rounded-lg px-3.5 py-2 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgba(192,38,211,.7)] transition hover:brightness-110",
};

/**
 * Submitknop die direct reageert: spinner + uitgeschakeld zolang de actie loopt (geen dubbelklikken).
 * confirm: vraag eerst om bevestiging (voor acties die mails versturen of iets weggooien).
 */
export function Button({ children, variant = "primary", name, value, confirm }: { children: ReactNode; variant?: keyof typeof STYLES; name?: string; value?: string; confirm?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending} aria-busy={pending}
      onClick={confirm ? (e) => { if (!window.confirm(confirm)) e.preventDefault(); } : undefined}
      className={`${STYLES[variant]} inline-flex items-center justify-center gap-2 disabled:cursor-wait disabled:opacity-70`}>
      {pending && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}
