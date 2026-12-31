import { json, mockFetch, type Call } from "./fetch";

type Inbound = { id: string; threadId: string; from: string; subject?: string; text: string; at?: Date };

/**
 * Een nep-Gmail: houdt bij wat er verstuurd is en welke berichten er binnenkomen.
 * Faalgedrag per test in te stellen (sendFails), zodat we retries en crashes kunnen naspelen.
 */
export function fakeGmail() {
  const sent: { raw: string; threadId?: string; id: string; decoded: string }[] = [];
  const inbox: Inbound[] = [];
  const state = { sendFails: [] as number[], tokenFails: false, getFails: new Set<string>(), seq: 0, listQueries: [] as string[] };

  const handler = (c: Call): Response | undefined => {
    if (c.url.startsWith("https://oauth2.googleapis.com/token")) {
      return state.tokenFails ? json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400) : json({ access_token: "at" });
    }
    if (!c.url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me")) return undefined;
    const u = new URL(c.url);
    const path = u.pathname.replace("/gmail/v1/users/me", "");
    if (path === "/messages/send" && c.method === "POST") {
      const status = state.sendFails.shift();
      if (status) return json({ error: { code: status, message: "nep-fout" } }, status);
      const body = c.body as { raw: string; threadId?: string };
      const id = `out${++state.seq}`;
      sent.push({ raw: body.raw, threadId: body.threadId, id, decoded: Buffer.from(body.raw, "base64url").toString("utf8") });
      return json({ id, threadId: body.threadId ?? `thr-${id}` });
    }
    if (path === "/messages" && c.method === "GET") {
      state.listQueries.push(u.searchParams.get("q") ?? "");
      return json({ messages: inbox.map((m) => ({ id: m.id, threadId: m.threadId })) });
    }
    const m = path.match(/^\/messages\/([^/]+)$/);
    if (m) {
      const out = sent.find((s) => s.id === m[1]);
      if (out) return json({ id: out.id, threadId: out.threadId, payload: { headers: [{ name: "Message-ID", value: out.decoded.match(/Message-ID: (\S+)/)?.[1] }] } });
      if (state.getFails.has(m[1])) return json({ error: "not found" }, 404);
      const msg = inbox.find((x) => x.id === m[1]);
      if (!msg) return json({ error: "not found" }, 404);
      return json({
        id: msg.id, threadId: msg.threadId, internalDate: String((msg.at ?? new Date()).getTime()),
        payload: { mimeType: "text/plain", headers: [{ name: "From", value: msg.from }, { name: "Subject", value: msg.subject ?? "Re: vraag" }], body: { data: Buffer.from(msg.text).toString("base64url") } },
      });
    }
    return json({ error: "onbekend nep-Gmail-pad " + path }, 500);
  };
  return { sent, inbox, state, handler };
}

/** Standaardopzet: nep-Gmail + nep-Slack; alle andere netwerkverkeer faalt hard. */
export function mockMailWorld() {
  const g = fakeGmail();
  const slack: unknown[] = [];
  const f = mockFetch(g.handler, (c) => (c.url.includes("hooks.slack") ? (slack.push(c.body), new Response("ok")) : undefined));
  return { ...g, slack, fetch: f };
}
