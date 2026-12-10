"use client";

import { useState } from "react";

export function CopyButton({ text, label = "Kopieer tekst" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
      className="rounded-lg px-3 py-1.5 text-xs font-medium text-ink ring-1 ring-inset ring-line hover:bg-white/[0.05]">
      {done ? "✓ Gekopieerd" : label}
    </button>
  );
}
