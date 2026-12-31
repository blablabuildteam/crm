"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Vangnet: een fout op één pagina laat de rest van het CRM (navigatie, andere pagina's) gewoon werken. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="mx-auto max-w-md space-y-3 py-24 text-center">
      <h1 className="text-lg font-semibold">Er ging iets mis op deze pagina</h1>
      <p className="text-sm text-muted">Probeer het opnieuw. Blijft het gebeuren, geef dan deze code door: <code className="text-ink">{error.digest ?? "onbekend"}</code></p>
      <div className="flex justify-center gap-2">
        <button onClick={reset} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">Opnieuw proberen</button>
        <Link href="/" className="rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-inset ring-line hover:bg-white/[0.05]">Naar het overzicht</Link>
      </div>
    </div>
  );
}
