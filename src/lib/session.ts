/**
 * Ondertekende sessie-cookie (HMAC-SHA256 via Web Crypto, werkt in proxy én server).
 * Sleutel: AUTH_SECRET, anders afgeleid van CRM_PASSWORD (wachtwoord wijzigen = iedereen uitloggen).
 */
export const SESSION_COOKIE = "crm_session";
const MAX_AGE = 60 * 60 * 24 * 14; // 14 dagen

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function key() {
  const secret = process.env.AUTH_SECRET || `crm:${process.env.CRM_PASSWORD ?? ""}:${process.env.CRON_SECRET ?? ""}`;
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function createSession(user: string) {
  const payload = b64url(enc.encode(JSON.stringify({ u: user, exp: Math.floor(Date.now() / 1000) + MAX_AGE })));
  const sig = b64url(await crypto.subtle.sign("HMAC", await key(), enc.encode(payload)));
  return { value: `${payload}.${sig}`, maxAge: MAX_AGE };
}

export async function readSession(token: string | undefined | null): Promise<{ u: string } | null> {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await key(), fromB64url(sig), enc.encode(payload));
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { u: string; exp: number };
    return data.exp > Date.now() / 1000 ? { u: data.u } : null;
  } catch {
    return null;
  }
}

/** Gebruikers: CRM_USERS="kevin:wachtwoord,anna:wachtwoord" of het enkele paar CRM_USER/CRM_PASSWORD. */
export function checkCredentials(user: string, pass: string) {
  const list = (process.env.CRM_USERS ?? "").split(",").map((x) => x.trim()).filter(Boolean)
    .map((x) => { const i = x.indexOf(":"); return [x.slice(0, i), x.slice(i + 1)] as const; });
  if (process.env.CRM_USER && process.env.CRM_PASSWORD) list.push([process.env.CRM_USER, process.env.CRM_PASSWORD]);
  let ok = false;
  for (const [u, p] of list) ok = safeStrEq(u.toLowerCase(), user.toLowerCase()) && safeStrEq(p, pass) || ok;
  return ok;
}

function safeStrEq(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
