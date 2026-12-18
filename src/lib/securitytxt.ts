import type { SecurityTxt } from "@/db/schema";

/**
 * security.txt (RFC 9116) ophalen en lezen.
 * Dit is géén test van de site: het is één publiek bestand dat precies hiervoor bestaat (zoals robots.txt).
 * We vragen alleen /.well-known/security.txt op (en de oude plek /security.txt), niets anders.
 */
const UA = "Mozilla/5.0 (compatible; blablabuild-crm; security.txt check; +https://blablabuild.com)";

export function parseSecurityTxt(text: string, url: string | null): SecurityTxt {
  const fields = new Map<string, string[]>();
  // Een PGP-ondertekend bestand heeft een kop en een handtekening; alleen de veldregels tellen.
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^\s*([A-Za-z-]+)\s*:\s*(.+?)\s*$/);
    if (!m || raw.trim().startsWith("#")) continue;
    const k = m[1].toLowerCase();
    fields.set(k, [...(fields.get(k) ?? []), m[2]]);
  }
  const contact = fields.get("contact") ?? [];
  const expires = fields.get("expires")?.[0] ?? null;
  const exp = expires ? new Date(expires) : null;
  const issues: string[] = [];
  if (!contact.length) issues.push("geen Contact-regel");
  if (!expires) issues.push("geen Expires-regel (verplicht)");
  else if (!exp || isNaN(exp.getTime())) issues.push("Expires is geen geldige datum");
  const expired = !!exp && !isNaN(exp.getTime()) && exp.getTime() < Date.now();
  if (expired) issues.push(`verlopen sinds ${exp!.toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })}`);
  const status: SecurityTxt["status"] = !contact.length ? "ongeldig" : expired ? "verlopen" : "ok";
  const finding = status === "verlopen" ? `jullie security.txt is ${issues.at(-1)}`
    : status === "ongeldig" ? "jullie security.txt mist een contactadres, dus een melder weet nog steeds niet waar die terechtkan" : null;
  return {
    status, url, contact, expires, issues, finding, checkedAt: new Date().toISOString(),
    policy: fields.get("policy")?.[0] ?? null, encryption: fields.get("encryption")?.[0] ?? null, hiring: fields.get("hiring")?.[0] ?? null,
    languages: fields.get("preferred-languages")?.[0] ?? null, canonical: fields.get("canonical")?.[0] ?? null,
  };
}

/** Haalt security.txt op. Geen bestand = "ontbreekt"; geen verbinding = "onbekend" (dan zeggen we er niets over). */
export async function checkSecurityTxt(domain: string): Promise<SecurityTxt> {
  const host = domain.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].toLowerCase();
  let reached = false;
  for (const path of ["/.well-known/security.txt", "/security.txt"]) {
    const url = `https://${host}${path}`;
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/plain" }, redirect: "follow", signal: AbortSignal.timeout(6000), cache: "no-store" });
      reached = true;
      if (!res.ok) continue;
      const type = res.headers.get("content-type") ?? "";
      const text = (await res.text()).slice(0, 32_000);
      // Veel sites geven een HTML-pagina met status 200 voor elk pad: dat is geen security.txt.
      if (/html/i.test(type) || /<html|<!doctype/i.test(text.slice(0, 500)) || !/^\s*contact\s*:/im.test(text) && !/^\s*expires\s*:/im.test(text)) continue;
      return parseSecurityTxt(text, res.url || url);
    } catch { /* time-out of geen verbinding: volgende plek proberen */ }
  }
  return {
    status: reached ? "ontbreekt" : "onbekend", url: null, contact: [], expires: null, policy: null, encryption: null, hiring: null, languages: null, canonical: null,
    issues: reached ? ["geen security.txt gevonden"] : [], checkedAt: new Date().toISOString(),
    finding: reached ? `${host} heeft geen security.txt, dus wie een lek in jullie app vindt, weet niet waar die het kan melden` : null,
  };
}
