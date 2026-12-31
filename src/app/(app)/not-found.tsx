import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md space-y-3 py-24 text-center">
      <div className="text-5xl font-semibold text-faint">404</div>
      <h1 className="text-lg font-semibold">Niet gevonden</h1>
      <p className="text-sm text-muted">Deze pagina of dit record bestaat niet (meer). Misschien is het verwijderd of samengevoegd.</p>
      <Link href="/" className="inline-block rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-inset ring-line hover:bg-white/[0.05]">Naar het overzicht</Link>
    </div>
  );
}
