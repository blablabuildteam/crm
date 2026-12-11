/**
 * Bedrijven die we nooit benaderen. Security- en pentestbedrijven (zoals Hadrian) zijn concurrenten:
 * een cold mail over "jouw app is misschien lek" naar een pentester is gênant en lekt onze aanpak.
 * Dezelfde patronen staan in SQL in drizzle/0013 (bestaande bedrijven). Postgres-regex kent geen \b.
 */
export const SECURITY_PATTERN =
  "penetration test|pen ?test|ethical hack|cyber ?security|cyber security|information security|infosec|network security|" +
  "computer & network security|application security|appsec|offensive security|red team|bug bounty|vulnerability (scan|management|assessment)|" +
  "attack surface|managed security|security operations|threat (intel|detection|hunting)|incident response|security awareness|" +
  "security audit|security testing|devsecops|zero trust";
const SECURITY_RE = new RegExp(SECURITY_PATTERN, "i");

export type OrgLike = { name?: string | null; industry?: string | null; keywords?: string[] | null; short_description?: string | null };

/** Geeft de reden terug als dit bedrijf uitgesloten is, anders null. */
export function exclusionReason(o: OrgLike): string | null {
  const text = [o.name, o.industry, ...(o.keywords ?? []), o.short_description].filter(Boolean).join(" | ");
  const m = text.match(SECURITY_RE);
  return m ? `security-bedrijf (${m[0].toLowerCase()})` : null;
}
