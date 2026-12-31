import { vi } from "vitest";

export type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Handler = (call: Call) => Response | Promise<Response> | undefined;

/**
 * Vervangt fetch: elke request gaat langs de handlers (eerste die een Response geeft wint).
 * Onbekende hosts falen hard, zodat een test nooit stilletjes het echte internet op gaat.
 */
export function mockFetch(...handlers: Handler[]) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const raw = init?.body;
    let body: unknown = raw;
    if (typeof raw === "string") { try { body = JSON.parse(raw); } catch { body = raw; } }
    else if (raw instanceof URLSearchParams) body = Object.fromEntries(raw);
    const headers = Object.fromEntries(new Headers(init?.headers ?? {}).entries());
    const call = { url, method: (init?.method ?? "GET").toUpperCase(), headers, body };
    calls.push(call);
    for (const h of handlers) { const r = await h(call); if (r) return r; }
    throw new Error(`Onverwachte netwerkcall in test: ${call.method} ${url}`);
  });
  vi.stubGlobal("fetch", fn);
  return { calls, fn, to: (part: string) => calls.filter((c) => c.url.includes(part)) };
}

export const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
export const when = (part: string, respond: (c: Call) => Response | Promise<Response>): Handler => (c) => (c.url.includes(part) ? respond(c) : undefined);
