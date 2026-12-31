/** Eén plek voor domeinen en e-mailadressen, zodat suppressie, dedupe en reply-herkenning altijd hetzelfde zien. */

const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.nl", "outlook.com", "outlook.nl", "live.com", "live.nl", "msn.com",
  "icloud.com", "me.com", "mac.com", "yahoo.com", "yahoo.nl", "ziggo.nl", "kpnmail.nl", "planet.nl", "home.nl", "xs4all.nl",
  "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "aol.com",
]);

/** "https://www.Acme.nl/pad?x" → "acme.nl". Leeg of ongeldig → null. */
export function normDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (s.includes("@") && !s.includes("/")) s = s.split("@").pop()!;
  s = s.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0].replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null;
}

export const normEmail = (e: string | null | undefined) => {
  const s = e?.trim().toLowerCase();
  return s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
};

export const emailDomain = (e: string | null | undefined) => normDomain(normEmail(e)?.split("@")[1]);

export const isFreeMail = (emailOrDomain: string | null | undefined) => {
  const d = emailOrDomain?.includes("@") ? emailDomain(emailOrDomain) : normDomain(emailOrDomain);
  return !!d && FREE_MAIL_DOMAINS.has(d);
};

/**
 * Hoort dit e-mailadres bij dit domein? acme.nl ↔ jan@acme.nl of jan@mail.acme.nl, en app.acme.nl ↔ jan@acme.nl
 * (de app draait op een subdomein van het bedrijf). Gratis mail hoort nergens bij.
 */
export function emailMatchesDomain(email: string | null | undefined, domain: string | null | undefined) {
  const e = emailDomain(email), d = normDomain(domain);
  if (!e || !d || isFreeMail(e)) return false;
  return e === d || e.endsWith(`.${d}`) || d.endsWith(`.${e}`);
}

/** Alleen http(s)-links uit externe data tonen (nooit javascript: of data:). */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}
