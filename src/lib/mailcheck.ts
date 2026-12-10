import { promises as dns } from "node:dns";
import type { MailCheck } from "@/db/schema";

/**
 * Publieke DNS-check van een maildomein: MX, SPF en DMARC.
 * Dit is precies wat elke ontvangende mailserver ook opvraagt. We doen GEEN request naar de website of app:
 * dat valt onder "testen" en mag pas na een getekende opdracht (zie het vibe-check procesdocument).
 */
const PROVIDERS = {
  google: { mx: /(google|googlemail)\.com\.?$/i, spf: /_spf\.google\.com/i, name: "Google Workspace" },
  microsoft: { mx: /(outlook|office365|protection\.outlook)\.com\.?$/i, spf: /spf\.protection\.outlook\.com/i, name: "Microsoft 365" },
} as const;

async function txt(name: string) {
  try { return (await dns.resolveTxt(name)).map((r) => r.join("")); } catch { return []; }
}

export async function checkMailDomain(domain: string): Promise<MailCheck> {
  const host = domain.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].toLowerCase();
  const [mx, rootTxt, dmarcTxt] = await Promise.all([
    dns.resolveMx(host).catch(() => [] as { exchange: string; priority: number }[]),
    txt(host),
    txt(`_dmarc.${host}`),
  ]);
  const provider: MailCheck["provider"] = !mx.length ? "none"
    : mx.some((m) => PROVIDERS.google.mx.test(m.exchange)) ? "google"
    : mx.some((m) => PROVIDERS.microsoft.mx.test(m.exchange)) ? "microsoft" : "other";
  const spf = rootTxt.find((t) => /^v=spf1/i.test(t)) ?? null;
  const dmarc = dmarcTxt.find((t) => /^v=DMARC1/i.test(t)) ?? null;
  const dmarcPolicy = dmarc?.match(/;\s*p=(\w+)/i)?.[1]?.toLowerCase() ?? null;

  const issues: string[] = [];
  if (provider === "none") return { provider, spf, dmarc, dmarcPolicy, issues: ["geen MX-record (domein ontvangt geen mail)"], verdict: "onbekend", finding: null, checkedAt: new Date().toISOString() };
  if (!dmarc) issues.push("jullie domein heeft geen DMARC-record");
  else if (dmarcPolicy === "none") issues.push("jullie DMARC staat op p=none");
  if (!spf) issues.push("er is geen SPF-record");
  else if (/[+]all\b/.test(spf)) issues.push("SPF staat op +all (iedereen mag namens jullie mailen)");
  else if (provider !== "other" && !PROVIDERS[provider].spf.test(spf) && !/redirect=/.test(spf)) issues.push(`SPF mist ${PROVIDERS[provider].name}`);

  const spoofable = !dmarc || dmarcPolicy === "none";
  const verdict: MailCheck["verdict"] = spoofable ? "spoofbaar" : issues.length ? "zwak" : "ok";
  const finding = issues.length ? issues.join(" en ") : null;
  return { provider, spf, dmarc, dmarcPolicy, issues, verdict, finding, checkedAt: new Date().toISOString() };
}
