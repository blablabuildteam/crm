import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = { title: "Vibe Check CRM", description: "Acquisitie-CRM met Apollo" };

const nav = [["/", "Dashboard"], ["/target-groups", "Doelgroepen"], ["/campaigns", "Campagnes"], ["/companies", "Bedrijven"], ["/settings", "Instellingen"]];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="nl" className="h-full antialiased">
      <body className="min-h-full bg-zinc-50 text-zinc-900">
        <header className="border-b bg-white">
          <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
            <span className="font-semibold">Vibe Check CRM</span>
            <nav className="flex gap-4 text-sm">{nav.map(([href, label]) => <Link key={href} href={href} className="text-zinc-600 hover:text-zinc-900">{label}</Link>)}</nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
