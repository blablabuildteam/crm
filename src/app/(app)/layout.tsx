import { Suspense } from "react";
import { cookies } from "next/headers";
import { Sidebar } from "@/components/sidebar";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { logout } from "../login/actions";

/** Gebruiker in een eigen Suspense-grens: zo blokkeert de cookie-check de laadschermen (loading.tsx) niet. */
async function CurrentUser() {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  const user = session?.u ?? "?";
  return (
    <>
      <div className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-xs font-semibold uppercase">{user.slice(0, 2)}</div>
      <div className="min-w-0 flex-1 truncate text-xs text-muted">{user}</div>
    </>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-screen md:flex">
      <Sidebar logout={logout} user={<Suspense fallback={<div className="h-8 w-8 rounded-full bg-white/5" />}><CurrentUser /></Suspense>} />
      <div className="relative min-w-0 flex-1">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_30%_0%,rgba(124,58,237,.16),transparent)]" />
        <main className="relative mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-6 md:py-8 lg:px-10">{children}</main>
      </div>
    </div>
  );
}
