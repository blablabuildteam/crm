import { cookies } from "next/headers";
import { Sidebar } from "@/components/sidebar";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  return (
    <div className="flex min-h-screen">
      <Sidebar user={session?.u ?? "?"} logout={logout} />
      <div className="relative min-w-0 flex-1">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_100%_at_30%_0%,rgba(124,58,237,.16),transparent)]" />
        <main className="relative mx-auto max-w-7xl space-y-6 px-6 py-8 lg:px-10">{children}</main>
      </div>
    </div>
  );
}
