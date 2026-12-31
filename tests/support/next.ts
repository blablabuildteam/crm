import { vi } from "vitest";

/**
 * Nabootsing van next/headers en next/navigation voor server actions in tests.
 * redirect() gooit (zoals in Next) een fout met de bestemming, zodat een test die kan controleren.
 */
export const jar = new Map<string, string>();
export const reqHeaders = new Map<string, string>();
export class Redirect extends Error { constructor(public to: string) { super(`redirect:${to}`); } }

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => { jar.set(k, v); },
    delete: (k: string) => { jar.delete(k); },
  }),
  headers: async () => new Headers(Object.fromEntries(reqHeaders)),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Redirect(to); },
  notFound: () => { throw new Redirect("404"); },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

export async function loginAs(user = "tester") {
  const { createSession, SESSION_COOKIE } = await import("@/lib/session");
  jar.set(SESSION_COOKIE, (await createSession(user)).value);
}
export function logoutAll() { jar.clear(); }

/** Voert een action uit en geeft de redirect-bestemming terug (of null als er geen redirect was). */
export async function run(fn: () => Promise<unknown>): Promise<string | null> {
  try { await fn(); return null; } catch (e) { if (e instanceof Redirect) return e.to; throw e; }
}

export const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
