"use client";

import Link, { useLinkStatus } from "next/link";
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Wordmark } from "./logo";

const NAV: { href: string; label: string; icon: string; group?: string }[] = [
  { href: "/", label: "Overzicht", icon: "M3 12l9-8 9 8M5 10v10h14V10" },
  { href: "/today", label: "Vandaag", icon: "M8 7V3M16 7V3M4 11h16M5 5h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM9 16l2 2 4-4" },
  { href: "/people", label: "People", icon: "M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6z" },
  { href: "/companies", label: "Companies", icon: "M4 20V6l8-3 8 3v14M9 20v-4h6v4M8 9h.01M12 9h.01M16 9h.01M8 13h.01M12 13h.01M16 13h.01" },
  { href: "/vibe-checks", label: "Vibe Checks", icon: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3zM9 12l2 2 4-4" },
  { href: "/research", label: "Research", icon: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3" },
  { href: "/target-groups", label: "Doelgroepen", icon: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8z", group: "Outreach" },
  { href: "/campaigns", label: "Campagnes", icon: "M4 6h16M4 12h10M4 18h6", group: "Outreach" },
  { href: "/insights", label: "Wat werkt", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2", group: "Outreach" },
  { href: "/playbook", label: "Playbook", icon: "M5 4h10a4 4 0 014 4v12H9a4 4 0 01-4-4V4zM9 8h6M9 12h6" , group: "Outreach" },
  { href: "/settings", label: "Instellingen", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-2.9 1.2V21a2 2 0 11-4 0v-.1A1.7 1.7 0 006 19.7l-.1.1a2 2 0 11-2.8-2.8l.1-.1A1.7 1.7 0 003 14H3a2 2 0 110-4h.1A1.7 1.7 0 004.3 6.1l-.1-.1a2 2 0 112.8-2.8l.1.1A1.7 1.7 0 0010 3.1V3a2 2 0 114 0v.1a1.7 1.7 0 002.9 1.2l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 001.2 2.9H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z", group: "Systeem" },
];

export function Sidebar({ user, logout }: { user: ReactNode; logout: () => Promise<void> }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
    <MobileNav path={path} active={active} logout={logout} />
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-panel/60 px-3 py-5 backdrop-blur md:flex">
      <Link href="/" className="mb-8 px-2">
        <Wordmark sub="CRM" />
      </Link>
      <nav className="flex-1 space-y-0.5">
        {NAV.map((n, i) => {
          const header = n.group && n.group !== NAV[i - 1]?.group ? n.group : null;
          return (
            <div key={n.href}>
              {header && <div className="mb-1 mt-5 px-3 text-[10px] font-medium uppercase tracking-[0.18em] text-faint">{header}</div>}
              <Link href={n.href} className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${active(n.href) ? "bg-white/[0.06] text-ink" : "text-muted hover:bg-white/[0.03] hover:text-ink"}`}>
                <svg viewBox="0 0 24 24" className={`h-4 w-4 ${active(n.href) ? "text-accent" : "text-faint group-hover:text-muted"}`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={n.icon} /></svg>
                {n.label}
                <NavDot active={active(n.href)} />
              </Link>
            </div>
          );
        })}
      </nav>
      <div className="flex items-center gap-2 rounded-xl border border-line bg-panel2/60 p-2.5">
        {user}
        <form action={logout}><button className="rounded-md px-2 py-1 text-xs text-faint hover:bg-white/5 hover:text-ink" title="Uitloggen">Uit</button></form>
      </div>
    </aside>
    </>
  );
}

/** Telefoon: balk bovenaan met een uitklapmenu (de zijbalk past daar niet). */
function MobileNav({ path, active, logout }: { path: string; active: (href: string) => boolean; logout: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  // Na navigeren het menu dichtdoen (state aanpassen tijdens render: geen extra effect nodig).
  if (path !== lastPath) { setLastPath(path); setOpen(false); }
  return (
    <div className="sticky top-0 z-30 border-b border-line bg-panel/90 backdrop-blur md:hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <Link href="/"><Wordmark sub="CRM" /></Link>
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Menu" className="rounded-lg p-2 text-muted ring-1 ring-inset ring-line">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} /></svg>
        </button>
      </div>
      {open && <nav className="grid grid-cols-2 gap-1 px-3 pb-3">
        {NAV.map((n) => <Link key={n.href} href={n.href} className={`rounded-lg px-3 py-2 text-sm ${active(n.href) ? "bg-white/[0.06] text-ink" : "text-muted"}`}>{n.label}</Link>)}
        <form action={logout} className="col-span-2"><button className="w-full rounded-lg px-3 py-2 text-left text-sm text-faint">Uitloggen</button></form>
      </nav>}
    </div>
  );
}

/** Puntje rechts: vast bij de actieve pagina, pulserend zodra je klikt (direct feedback). */
function NavDot({ active }: { active: boolean }) {
  const { pending } = useLinkStatus();
  if (pending) return <span className="ml-auto h-1.5 w-1.5 animate-ping rounded-full bg-accent" />;
  return active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent" /> : null;
}
