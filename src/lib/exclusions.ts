/**
 * Bedrijven die we nooit benaderen. Security- en pentestbedrijven (zoals Hadrian) zijn concurrenten:
 * een cold mail over "jouw app is misschien lek" naar een pentester is gênant en lekt onze aanpak.
 * Dezelfde patronen gebruikt enroll.ts in SQL. Postgres-regex kent geen \b, dus de woordgrens aan de voorkant
 * schrijven we uit; zo werkt hetzelfde patroon in JS én Postgres. Achteraan geen grens: "pentesting", "red teaming".
 * Zonder die grens matchte "tailored team" op "red team" en "open testing" op "pen test".
 */
const TERMS =
  "penetration test|pen ?test|ethical hack|cyber ?security|cyber security|information security|infosec|network security|" +
  "computer & network security|application security|appsec|offensive security|red team|bug bounty|vulnerability (scan|management|assessment)|" +
  "attack surface|managed security|security operations|threat (intel|detection|hunting)|incident response|security awareness|" +
  "security audit|security testing|devsecops|zero trust";
export const SECURITY_PATTERN = `(^|[^a-z0-9])(${TERMS})`;
const SECURITY_RE = new RegExp(SECURITY_PATTERN, "i");

export type OrgLike = { name?: string | null; industry?: string | null; keywords?: string[] | null; short_description?: string | null };

/** Geeft de reden terug als dit bedrijf uitgesloten is, anders null. */
export function exclusionReason(o: OrgLike): string | null {
  const text = [o.name, o.industry, ...(o.keywords ?? []), o.short_description].filter(Boolean).join(" | ");
  const m = text.match(SECURITY_RE);
  return m ? `security-bedrijf (${m[2].toLowerCase()})` : null;
}
