/**
 * Ondertekende sessie-cookie (HMAC-SHA256 via Web Crypto, werkt in proxy én server).
 *
 * - Sleutel: AUTH_SECRET (verplicht, liefst 32+ tekens). Zonder AUTH_SECRET kan niemand inloggen: we vallen nooit terug op iets raadbaars.
 * - Elke sessie draagt een vingerafdruk van het huidige wachtwoord van die gebruiker. Wachtwoord wijzigen of iemand
 *   uit CRM_USERS halen = die sessies zijn direct ongeldig (ook gestolen cookies).
 */
export const SESSION_COOKIE = "crm_session";
const MAX_AGE = 60 * 60 * 24 * 14; // 14 dagen

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export const authConfigured = () => !!process.env.AUTH_SECRET?.trim();
/** Werkt, maar raadbaar: Instellingen waarschuwt onder de 32 tekens. */
export const authSecretWeak = () => (process.env.AUTH_SECRET ?? "").length < 32;

async function key() {
  if (!authConfigured()) throw new Error("AUTH_SECRET ontbreekt");
  return crypto.subtle.importKey("raw", enc.encode(process.env.AUTH_SECRET!), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

/** Gebruikers: CRM_USERS="kevin:wachtwoord,anna:wachtwoord" en/of het enkele paar CRM_USER/CRM_PASSWORD. */
export function users(): Map<string, string> {
  const m = new Map<string, string>();
  for (const entry of (process.env.CRM_USERS ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const i = entry.indexOf(":");
    if (i > 0 && i < entry.length - 1) m.set(entry.slice(0, i).trim().toLowerCase(), entry.slice(i + 1));
  }
  if (process.env.CRM_USER && process.env.CRM_PASSWORD) m.set(process.env.CRM_USER.trim().toLowerCase(), process.env.CRM_PASSWORD);
  return m;
}

/** Korte vingerafdruk van het wachtwoord (HMAC met AUTH_SECRET, dus niet terug te rekenen). */
async function fingerprint(user: string, pass: string) {
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(`pw:${user}:${pass}`));
  return b64url(new Uint8Array(sig).slice(0, 12));
}

export async function createSession(user: string) {
  const u = user.trim().toLowerCase();
  const pass = users().get(u);
  if (pass === undefined) throw new Error("Onbekende gebruiker");
  const payload = b64url(enc.encode(JSON.stringify({ u, pv: await fingerprint(u, pass), exp: Math.floor(Date.now() / 1000) + MAX_AGE })));
  const sig = b64url(await crypto.subtle.sign("HMAC", await key(), enc.encode(payload)));
  return { value: `${payload}.${sig}`, maxAge: MAX_AGE };
}

export async function readSession(token: string | undefined | null): Promise<{ u: string } | null> {
  if (!token || !authConfigured()) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", await key(), fromB64url(sig), enc.encode(payload)))) return null;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { u: string; pv?: string; exp: number };
    if (!(data.exp > Date.now() / 1000)) return null;
    const pass = users().get(data.u);
    if (pass === undefined || data.pv !== (await fingerprint(data.u, pass))) return null;
    return { u: data.u };
  } catch {
    return null;
  }
}

export function checkCredentials(user: string, pass: string) {
  let ok = false;
  const want = user.trim().toLowerCase();
  // Altijd alle gebruikers langs (constante tijd, ongeacht welke naam bestaat).
  for (const [u, p] of users()) ok = (safeStrEq(u, want) && safeStrEq(p, pass)) || ok;
  return ok;
}

function safeStrEq(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Alleen een pad binnen dit CRM; alles wat naar een ander domein kan wijzen wordt "/". */
export function safeNext(next: string | null | undefined) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  try {
    const u = new URL(next, "http://crm.local");
    return u.origin === "http://crm.local" && !u.pathname.startsWith("/login") ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}
