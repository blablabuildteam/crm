"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">Gebruiker</span>
        <input name="user" key={state.user ?? ""} defaultValue={state.user} autoComplete="username" required autoFocus={!state.user} className="w-full rounded-xl px-4 py-3 text-[15px]" placeholder="blablabuild" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">Wachtwoord</span>
        <input name="password" type="password" autoComplete="current-password" required autoFocus={!!state.user} className="w-full rounded-xl px-4 py-3 text-[15px]" placeholder="••••••••••" />
      </label>
      {state.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      <button type="submit" disabled={pending}
        className="vibe-bg group relative w-full overflow-hidden rounded-xl px-4 py-3 text-[15px] font-semibold text-white shadow-[0_10px_40px_-10px_rgba(192,38,211,.6)] transition hover:brightness-110 disabled:opacity-60">
        <span className="relative">{pending ? "Even checken…" : "Binnenkomen →"}</span>
      </button>
    </form>
  );
}
