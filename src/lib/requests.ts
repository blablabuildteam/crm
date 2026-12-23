import type { schema } from "@/db";
import type { WebsiteRequest } from "@/db/schema";

type Company = typeof schema.companies.$inferSelect;

/** De keuzes uit het websiteformulier, in gewone taal. Onbekende waarden laten we zien zoals ze binnenkwamen. */
const LABELS: Record<string, string> = {
  lovable: "Lovable", bolt: "Bolt", cursor: "Cursor", "claude-code": "Claude Code", codex: "Codex / ChatGPT", replit: "Replit", v0: "v0",
  other: "Iets anders", unknown: "Weet niet",
  "live-customers": "Live, met klanten", "live-internal": "Intern in gebruik", building: "Nog in ontwikkeling",
  personal: "Persoonsgegevens", payments: "Betalingen", logins: "Accounts en logins", business: "Bedrijfsgevoelige data", none: "Niets gevoeligs",
  high: "Hoog", mid: "Middel", low: "Laag",
};
export const human = (v?: string | null) => v?.split(",").map((x) => LABELS[x.trim()] ?? x.trim()).filter(Boolean).join(", ") || null;

const DONE = ["won", "lost", "do_not_contact"];
const TALKING = ["vibe_check", "proposal"];

/** Is er na deze aanvraag al gescand? */
export const scannedAfter = (co: Company, r: WebsiteRequest) => Boolean(co.vibeCheckAt && co.vibeCheckAt > new Date(r.at));

/** Open = er moet nog iets gebeuren: de pre-scan draaien, of het gesprek inplannen. */
export function isOpenRequest(co: Company) {
  const r = co.websiteRequest;
  if (!r || co.vibeCheckRun || DONE.includes(co.stage)) return false;
  return r.kind === "prescan" ? !scannedAfter(co, r) : !TALKING.includes(co.stage);
}

/** Eén zin: wat is nu de volgende stap voor deze aanvraag? */
export function nextStep(co: Company, met: boolean) {
  const r = co.websiteRequest;
  if (!r) return null;
  if (co.stage === "won") return "Gewonnen. Plan de start en de hertest.";
  if (co.stage === "lost" || co.stage === "do_not_contact") return "Afgesloten, niets meer te doen.";
  if (co.stage === "proposal") return "Voorstel ligt er: opvolgen.";
  if (co.vibeCheckRun) return "De scan loopt. Het rapport komt hier vanzelf binnen.";
  if (r.kind === "prescan" && !scannedAfter(co, r)) {
    return r.domainMatch ? `Start de pre-scan op ${r.domain}.` : `Bevestig eerst dat ${r.name} over ${r.domain} gaat. Daarna kan de pre-scan starten.`;
  }
  if (met || co.stage === "vibe_check") return "Gesprek staat of is geweest: maak een voorstel, of sluit af.";
  return r.kind === "prescan" ? `Plan 30 minuten met ${r.name} om de uitkomst te bespreken.` : `Plan een verkenningsgesprek met ${r.name}.`;
}
