import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, safeNext, SESSION_COOKIE } from "@/lib/session";
import { Wordmark } from "@/components/logo";
import { LoginForm } from "./form";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const nextPath = safeNext(typeof next === "string" ? next : null);
  // Al ingelogd? Dan direct door.
  if (await readSession((await cookies()).get(SESSION_COOKIE)?.value)) redirect(nextPath);
  return (
    <main className="relative grid min-h-screen overflow-hidden lg:grid-cols-[1.1fr_1fr]">
      {/* Linkerkant: sfeer */}
      <section className="relative hidden overflow-hidden border-r border-line lg:block">
        <div className="orb absolute -left-24 top-10 h-[420px] w-[420px] rounded-full bg-violet-600/50" />
        <div className="orb orb-2 absolute bottom-[-80px] right-[-40px] h-[460px] w-[460px] rounded-full bg-fuchsia-600/40" />
        <div className="orb absolute bottom-40 left-40 h-[260px] w-[260px] rounded-full bg-orange-500/30" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Wordmark size="lg" />
          <div className="max-w-lg">
            <p className="mb-4 text-xs font-medium uppercase tracking-[0.25em] text-muted">blablabuild CRM</p>
            <h1 className="text-5xl font-semibold leading-[1.05] tracking-tight">
              Eén goed bericht.<br />De juiste persoon.<br /><span className="vibe-text">Op het juiste moment.</span>
            </h1>
            <p className="mt-6 max-w-md text-[15px] leading-relaxed text-muted">
              Kleine lijst, echte research, zelf geschreven. Hier zie je wie we benaderen, wie reageert en wie met ons aan tafel komt.
            </p>
          </div>
          <div className="flex gap-8 text-xs text-faint">
            <span>Niet faken</span><span>Kleine lijst</span><span>Ze hebben opties</span><span>Laat ze glimlachen</span><span>Niet scrollen</span>
          </div>
        </div>
      </section>

      {/* Rechterkant: formulier */}
      <section className="relative flex items-center justify-center p-6">
        <div className="orb absolute right-10 top-10 h-64 w-64 rounded-full bg-violet-700/25 lg:hidden" />
        <div className="vibe-ring relative w-full max-w-sm rounded-3xl bg-panel/80 p-8 shadow-2xl backdrop-blur-xl">
          <div className="mb-8">
            <div className="mb-6 lg:hidden"><Wordmark sub="CRM" /></div>
            <h2 className="text-2xl font-semibold tracking-tight">Welkom terug</h2>
            <p className="mt-1 text-sm text-muted">Log in om je pipeline te zien.</p>
          </div>
          <LoginForm next={nextPath} />
        </div>
      </section>
    </main>
  );
}
