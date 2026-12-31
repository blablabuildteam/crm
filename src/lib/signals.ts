import type { schema } from "@/db";

type Company = typeof schema.companies.$inferSelect;
/** sizeRange/stackFilter/fundingWithinMonths komen uit de Apollo-filters van de doelgroep: Apollo's bedrijfszoeker geeft die velden niet terug, maar het bedrijf voldeed er wel aan. */
type Enrichment = { tech?: string[]; keywords?: string[]; lastFundingDate?: string; sizeRange?: string; stackFilter?: boolean; fundingWithinMonths?: number };

/** Moderne app-stacks: snel te bouwen (vaak met AI), en precies waar de vibe check lekken vindt. */
export const STACKS: Record<string, RegExp> = {
  vercel: /vercel/i, nextjs: /next\.?js/i, supabase: /supabase/i, firebase: /firebase/i, netlify: /netlify/i,
  react: /^react/i, bubble: /bubble/i, webflow: /webflow/i, lovable: /lovable/i, replit: /replit/i, heroku: /heroku/i, render: /^render/i, railway: /railway/i, auth0: /auth0/i,
  stripe: /stripe/i, aws: /amazon web services|aws/i, flutterflow: /flutterflow/i, retool: /retool/i,
};
const APP_STACKS = ["modern", "vercel", "nextjs", "supabase", "firebase", "netlify", "bubble", "lovable", "replit", "flutterflow", "retool", "render", "railway", "heroku", "auth0"];
export const AUTO_PREFIXES = ["stack:", "mail:", "trigger:", "size:", "scan:", "funding:", "sector:", "securitytxt:"];
/** Sector uit Apollo-keywords + industry: zo zie je per bedrijf welk sectorbericht past, ongeacht via welke groep het binnenkwam. */
export const SECTORS: Record<string, RegExp> = {
  ai: /artificial intelligence|machine learning|generative ai|\bllm\b|^ai$/i,
  fintech: /fintech|payments|insurtech|financial services|banking|insurance/i,
  health: /health|medical|zorg/i,
  edtech: /edtech|e-learning|education/i,
  hr: /hr tech|recruit|human resources|staffing|hr software/i,
  legal: /legal/i,
  proptech: /proptech|real estate/i,
  marketplace: /marketplace/i,
  ecommerce: /e-?commerce|retail/i,
  bureau: /digital agency|web development|app development|web design|software development agency/i,
  saas: /\bsaas\b|software as a service/i,
};

export function autoLabels(co: Company): string[] {
  const e = (co.enrichment ?? {}) as Enrichment;
  const out = new Set<string>();
  for (const t of e.tech ?? []) for (const [k, re] of Object.entries(STACKS)) if (re.test(t)) out.add(`stack:${k}`);
  const words = [...(e.keywords ?? []), co.industry ?? ""].filter(Boolean);
  for (const [k, re] of Object.entries(SECTORS)) if (words.some((w) => re.test(w))) out.add(`sector:${k}`);
  if (co.mailCheck && co.mailCheck.verdict !== "onbekend") out.add(`mail:${co.mailCheck.verdict}`);
  if (co.securityTxt && co.securityTxt.status !== "onbekend") out.add(`securitytxt:${co.securityTxt.status}`);
  if (co.triggerType) out.add(`trigger:${co.triggerType}`);
  if (e.lastFundingDate && Date.now() - new Date(e.lastFundingDate).getTime() < 365 * 864e5) out.add("funding:recent");
  else if (e.fundingWithinMonths) out.add(`funding:<${e.fundingWithinMonths}m`);
  if (e.stackFilter && !(e.tech ?? []).length) out.add("stack:modern");
  const n = co.employeeCount ?? 0;
  if (n) out.add(`size:${n < 10 ? "1-9" : n <= 50 ? "10-50" : n <= 200 ? "51-200" : n <= 500 ? "201-500" : "500+"}`);
  if (co.scanAt) out.add("scan:gedaan");
  return [...out];
}

/**
 * Tier = hoeveel moeite we per lead steken. Bij een vibe check van €4k+ loont maatwerk bij de beste leads.
 * A (≥6): pre-scan/maatwerk na een "ja" · B (3–5): zelfscan aanbieden · C (<3): licht, LinkedIn.
 */
export function scoreCompany(co: Company, labels: string[]) {
  const reasons: string[] = [];
  let s = 0;
  const e = (co.enrichment ?? {}) as Enrichment;
  // Geen exact aantal? Dan de bandbreedte uit het doelgroepfilter (bv. "11-200"), maar alleen als die helemaal binnen
  // één klasse valt: "2-200" kan ook een eenmanszaak zijn, dus dat telt niet.
  const [lo, hi] = (e.sizeRange ?? "").split("-").map(Number);
  const n = co.employeeCount ?? (lo >= 10 && hi <= 200 ? 50 : lo > 200 && hi <= 500 ? 300 : 0);
  if (n >= 10 && n <= 200) { s += 2; reasons.push("+2 omvang 10–200 fte (budget, beslisser bereikbaar)"); }
  else if (n > 200 && n <= 500) { s += 1; reasons.push("+1 omvang 201–500 fte"); }
  else if (n > 0 && n < 10) { reasons.push("0 kleiner dan 10 fte (budget voor €4k twijfelachtig)"); }
  if (labels.some((l) => APP_STACKS.includes(l.slice(6)) && l.startsWith("stack:"))) { s += 2; reasons.push("+2 bouwt met een moderne app-stack"); }
  if (labels.includes("stack:stripe")) { s += 1; reasons.push("+1 verwerkt betalingen (Stripe)"); }
  if (co.trigger) { s += 2; reasons.push("+2 gecheckte trigger: waarom nu"); }
  if (labels.includes("funding:recent")) { s += 1; reasons.push("+1 funding < 12 mnd (due diligence)"); }
  else if (labels.some((l) => l.startsWith("funding:<"))) { s += 1; reasons.push("+1 recente funding volgens Apollo-filter (due diligence)"); }
  if (labels.some((l) => ["securitytxt:ontbreekt", "securitytxt:verlopen", "securitytxt:ongeldig"].includes(l))) { s += 1; reasons.push("+1 geen (geldige) security.txt: concreet haakje, nergens om een lek te melden"); }
  if (labels.includes("mail:spoofbaar")) { s += 1; reasons.push("+1 domein spoofbaar (aantoonbaar, concreet haakje)"); }
  if (co.scanAt) { s += 4; reasons.push("+4 deed de zelfscan"); }
  const tier = s >= 6 ? "A" : s >= 3 ? "B" : "C";
  return { tier, score: s, reasons };
}

export function mergeLabels(existing: string[], auto: string[]) {
  return [...new Set([...existing.filter((l) => !AUTO_PREFIXES.some((p) => l.startsWith(p))), ...auto])].sort();
}

export const TIER_INFO: Record<string, { name: string; offer: string }> = {
  A: { name: "A · maatwerk", offer: "Persoonlijke hook + aanbod pre-scan na een ja. Mail + LinkedIn." },
  B: { name: "B · zelfscan", offer: "Vraag of je de zelfscan mag sturen (link pas na ja of in opvolging)." },
  C: { name: "C · licht", offer: "Alleen LinkedIn: volgen, reageren, pas berichten als ze reageren." },
};

/** Wat we zeker weten omdat het bedrijf door het doelgroepfilter kwam (Apollo's bedrijfszoeker geeft het zelf niet terug). */
export function factsFromFilters(f: Record<string, unknown>) {
  const ranges = (f.organization_num_employees_ranges as string[] | undefined)?.map((r) => r.split(",").map(Number)) ?? [];
  const funding = f.latest_funding_date_range as { min?: string } | undefined;
  return {
    ...(ranges.length ? { sizeRange: `${Math.min(...ranges.map((r) => r[0]))}-${Math.max(...ranges.map((r) => r[1]))}` } : {}),
    ...(f.currently_using_any_of_technology_uids ? { stackFilter: true } : {}),
    ...(funding?.min ? { fundingWithinMonths: Math.round((Date.now() - new Date(funding.min).getTime()) / (30 * 864e5)) } : {}),
  };
}

