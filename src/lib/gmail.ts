/**
 * Gmail via de REST-API (geen extra dependency). OAuth met een Google Cloud OAuth-client
 * van het type "Web application" in jullie eigen Workspace ("Internal" consent screen).
 * Scopes: versturen + lezen (lezen is nodig om replies en bounces te zien).
 */
import { randomBytes } from "crypto";

export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
];

export function oauthRedirectUri(origin: string) {
  return `${process.env.APP_URL ?? origin}/api/google/callback`;
}

export function authUrl(origin: string, state: string) {
  const id = process.env.GOOGLE_CLIENT_ID;
  if (!id) throw new Error("GOOGLE_CLIENT_ID ontbreekt");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: id, redirect_uri: oauthRedirectUri(origin), response_type: "code", access_type: "offline",
    prompt: "consent", include_granted_scopes: "true", scope: GMAIL_SCOPES.join(" "), state,
  }).toString();
  return u.toString();
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }),
  });
  const json = await res.json() as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(`Google token: ${json.error ?? res.status} ${json.error_description ?? ""}`);
  return json;
}

export const exchangeCode = (code: string, origin: string) => tokenRequest({ code, grant_type: "authorization_code", redirect_uri: oauthRedirectUri(origin) });
export const refreshAccessToken = async (refreshToken: string) => (await tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" })).access_token!;

/** Fout van de Gmail-API, met de HTTP-status (4xx = blijvend, behalve 429; 5xx = tijdelijk). */
export class GmailError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export class Gmail {
  constructor(private token: string) {}
  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
      ...init, headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json", ...(init.headers ?? {}) }, cache: "no-store",
    });
    const text = await res.text();
    if (!res.ok) throw new GmailError(res.status, `Gmail ${res.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  }
  profile() { return this.call<{ emailAddress: string; historyId: string }>("/profile"); }
  send(raw: string, threadId?: string | null) {
    return this.call<{ id: string; threadId: string }>("/messages/send", { method: "POST", body: JSON.stringify({ raw, ...(threadId ? { threadId } : {}) }) });
  }
  list(q: string, max = 100, pageToken?: string) {
    return this.call<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string }>(`/messages?${new URLSearchParams({ q, maxResults: String(max), ...(pageToken ? { pageToken } : {}) })}`);
  }
  /** Het echte Message-ID van een verstuurd bericht (Gmail kan het onze vervangen); nodig voor In-Reply-To van de opvolging. */
  async messageId(id: string) {
    const m = await this.call<GmailMessage>(`/messages/${id}?${new URLSearchParams({ format: "metadata", metadataHeaders: "Message-ID" })}`);
    return header(m, "Message-ID");
  }
  get(id: string) { return this.call<GmailMessage>(`/messages/${id}?format=full`); }
}

export type GmailPart = { mimeType?: string; body?: { data?: string }; parts?: GmailPart[]; headers?: { name: string; value: string }[] };
export type GmailMessage = { id: string; threadId: string; internalDate?: string; labelIds?: string[]; snippet?: string; payload?: GmailPart };

export function header(m: GmailMessage, name: string) {
  return m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? null;
}

/** Platte tekst uit een Gmail-bericht (text/plain, anders gestripte HTML). */
export function plainText(m: GmailMessage): string {
  const find = (p: GmailPart | undefined, type: string): string | null => {
    if (!p) return null;
    if (p.mimeType === type && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8");
    for (const c of p.parts ?? []) { const r = find(c, type); if (r) return r; }
    return null;
  };
  const txt = find(m.payload, "text/plain");
  if (txt) return txt;
  const html = find(m.payload, "text/html") ?? "";
  return html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();
}

/** Haalt het geciteerde deel ("Op ... schreef ...:", "> ...", Outlook-kop) van een reply af. */
export function stripQuoted(text: string) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  const intro = /(schreef|wrote|geschreven|a écrit|schrieb)\b.{0,80}:?\s*$/i;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*>/.test(l)) break;
    // "Op wo 30 dec 2026 om 10:00 schreef Kevin <k@x.nl>:" — ook als Gmail de regel in tweeën brak
    if (/^\s*(Op|On|Am|Le) .{3,160}/i.test(l) && (intro.test(l) || intro.test(`${l} ${lines[i + 1] ?? ""}`))) break;
    if (/^-{2,}\s*(Original Message|Oorspronkelijk bericht|Doorgestuurd bericht|Forwarded message)/i.test(l)) break;
    if (/^_{8,}\s*$/.test(l)) break; // Outlook-scheidingslijn
    if (/^(Van|From):\s/i.test(l) && out.length > 0) break;
    out.push(l);
  }
  return out.join("\n").trim();
}

const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);

/** Bouwt een platte-tekst mail (RFC 2822) en geeft base64url + het Message-ID terug. */
export function buildRaw(input: { from: string; fromName?: string | null; to: string; subject: string; body: string; inReplyTo?: string | null }) {
  const domain = input.from.split("@")[1] ?? "mail.local";
  const messageId = `<${randomBytes(12).toString("hex")}@${domain}>`;
  const headers = [
    `From: ${input.fromName ? `${encodeHeader(input.fromName)} <${input.from}>` : input.from}`,
    `To: ${input.to}`,
    `Subject: ${encodeHeader(input.subject)}`,
    `Message-ID: ${messageId}`,
    ...(input.inReplyTo ? [`In-Reply-To: ${input.inReplyTo}`, `References: ${input.inReplyTo}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  const body = Buffer.from(input.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  return { raw: Buffer.from(`${headers.join("\r\n")}\r\n\r\n${body}`, "utf8").toString("base64url"), messageId };
}
