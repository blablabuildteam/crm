import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";

type Contact = typeof schema.contacts.$inferSelect;
type Company = typeof schema.companies.$inferSelect;

export const VARS: Record<string, string> = {
  first_name: "voornaam",
  company: "bedrijfsnaam",
  city: "plaats",
  domain: "domein, bv. acme.nl",
  vibe_hook: "door een mens goedgekeurde hook",
  mail_finding: "uitkomst DNS-mailcheck, bv. 'jullie DMARC staat op p=none en SPF mist Google Workspace' (alleen als er iets mis is)",
  securitytxt_finding: "uitkomst security.txt-check, bv. 'acme.nl heeft geen security.txt, dus wie een lek vindt, weet niet waar die het kan melden' (alleen als hij ontbreekt of verlopen is)",
  trigger: "het haakje bij het bedrijf, bv. 'Philip was te gast in Dutch Dragons #97' (uit een lijst-doelgroep)",
  scan_link: "persoonlijke link naar de gratis pre-scan (blablabuild.com/vibe-check?ref=…); de aanvraag wordt aan dit contact gekoppeld",
  colleague_first_name: "voornaam van de andere beslisser (founder ↔ CTO), bv. 'Ik heb {{colleague_first_name}} ook even gemaild'",
};

export function scanLink(refCode: string | null | undefined) {
  if (!refCode) return null;
  const base = process.env.SCAN_URL ?? "https://www.blablabuild.com/vibe-check";
  return `${base}${base.includes("?") ? "&" : "?"}ref=${refCode}`;
}

export function buildVars(c: Contact, co: Company | null | undefined, hookSnapshot?: string | null, colleague?: Contact | null): Record<string, string | null | undefined> {
  return {
    colleague_first_name: colleague?.firstName,
    first_name: c.firstName, last_name: c.lastName, company: co?.name, city: c.city ?? co?.city,
    domain: co?.domain?.replace(/^www\./, ""), vibe_hook: c.hook ?? hookSnapshot,
    mail_finding: co?.mailCheck?.finding, securitytxt_finding: co?.securityTxt?.finding, trigger: co?.trigger, scan_link: scanLink(c.refCode),
  };
}

/** Welke {{variabelen}} gebruikt een tekst? */
export const usedVars = (...texts: (string | null | undefined)[]) =>
  new Set(texts.flatMap((t) => [...(t ?? "").matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1])));

/** Let op: de website (lib/attribution-shared.ts, sanitizeRef) accepteert alleen precies dit formaat. Pas daar mee aan. */
export function newRefCode() {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => a[b % a.length]).join("");
}

export async function ensureRefCode(c: Contact) {
  if (c.refCode) return c.refCode;
  const code = newRefCode();
  await db().update(schema.contacts).set({ refCode: code }).where(eq(schema.contacts.id, c.id));
  c.refCode = code;
  return code;
}

/** De andere beslisser bij hetzelfde bedrijf (founder ↔ CTO), voor {{colleague_first_name}}. */
export async function colleagueOf(c: Contact): Promise<Contact | null> {
  if (!c.companyId) return null;
  const others = await db().select().from(schema.contacts).where(and(eq(schema.contacts.companyId, c.companyId), ne(schema.contacts.id, c.id)));
  const want = c.role === "tech" ? ["founder", "founder_tech"] : ["tech", "founder_tech"];
  return others.find((o) => want.includes(o.role ?? "") && o.firstName) ?? others.find((o) => (o.role === "founder" || o.role === "tech") && o.firstName) ?? null;
}
