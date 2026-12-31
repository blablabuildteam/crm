import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="space-y-3 text-center">
        <div className="text-5xl font-semibold text-faint">404</div>
        <p className="text-sm text-muted">Deze pagina bestaat niet.</p>
        <Link href="/" className="text-sm text-violet-300 hover:underline">Naar het CRM</Link>
      </div>
    </main>
  );
}
