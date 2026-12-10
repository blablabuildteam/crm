"use client";

import { useActionState, useState } from "react";
import { checkDraftAction, type CheckState } from "@/app/(app)/actions";
import { lintDraft } from "@/lib/playbook";

const RULE_LABEL: Record<string, string> = {
  dont_fake_it: "Niet faken", they_have_options: "Ze hebben opties", make_them_smile: "Glimlach", no_scrolling: "Niet scrollen",
  hook_first: "Hook eerst", no_self_intro: "Geen zelf-intro", ask_for_reply: "Vraagt om reply",
};

/** Live woorden/regels-check + optionele Claude-check tegen de 5 regels. */
export function DraftChecker({ name = "body", defaultValue, template, format, rows = 6, label = "Mail" }: { name?: string; defaultValue?: string | null; template?: boolean; format?: string; rows?: number; label?: string }) {
  const [text, setText] = useState(defaultValue ?? "");
  const [state, action, pending] = useActionState<CheckState, FormData>(checkDraftAction, {});
  const live = lintDraft(text, { template });
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-muted">{label}</span>
        <span className={`tabular-nums ${live.words > 90 ? "text-bad" : live.words > 75 ? "text-warn" : "text-faint"}`}>{live.words} woorden</span>
      </div>
      <textarea name={name} rows={rows} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-lg px-3 py-2 text-sm leading-relaxed" />
      {live.issues.length > 0 && (
        <ul className="space-y-1 text-xs">{live.issues.map((i, n) => <li key={n} className={i.level === "error" ? "text-bad" : "text-warn"}>{i.level === "error" ? "⛔" : "⚠️"} {i.text}</li>)}</ul>
      )}
      <div className="flex items-center gap-2">
        <button type="button" disabled={pending || !text.trim()} onClick={() => { const f = new FormData(); f.set("text", text); f.set("deep", "1"); f.set("format", format ?? ""); f.set("template", template ? "1" : "0"); action(f); }}
          className="rounded-lg border border-line bg-white/[0.03] px-3 py-1.5 text-xs text-ink hover:bg-white/[0.07] disabled:opacity-50">
          {pending ? "Claude leest mee…" : "✨ Check met Claude tegen de 5 regels"}
        </button>
      </div>
      {state.error && <p className="text-xs text-bad">{state.error}</p>}
      {state.ai && state.text === text && (
        <div className="rounded-xl border border-line bg-white/[0.02] p-3 text-xs">
          <div className="mb-2 flex flex-wrap gap-1.5">{state.ai.rules.map((r) => (
            <span key={r.rule} title={r.note} className={`rounded-full px-2 py-0.5 ring-1 ring-inset ${r.pass ? "bg-emerald-400/10 text-emerald-300 ring-emerald-400/20" : "bg-red-400/10 text-red-300 ring-red-400/20"}`}>{r.pass ? "✓" : "✗"} {RULE_LABEL[r.rule] ?? r.rule}</span>))}</div>
          {state.ai.sounds_ai_written && <p className="mb-1 text-warn">Klinkt AI-geschreven.</p>}
          <p className="text-ink"><b>Grootste fix:</b> {state.ai.biggest_fix}</p>
          <ul className="mt-2 space-y-0.5 text-muted">{state.ai.rules.filter((r) => !r.pass).map((r) => <li key={r.rule}>· {r.note}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
