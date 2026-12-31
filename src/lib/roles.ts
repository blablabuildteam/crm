/**
 * Per bedrijf benaderen we twee mensen, elk met een eigen invalshoek:
 * - founder: CEO/founder/eigenaar → zakelijk risico (klant, investeerder, reputatie, €)
 * - tech: CTO/head of engineering → technisch (snel gebouwd, stack, data in de client)
 * Iemand die "Co-founder & CTO" is, telt als allebei.
 */
export type Role = "founder" | "tech" | "founder_tech" | "other";

const TECH: [RegExp, number][] = [
  [/\b(cto|chief technology|chief technical)\b/i, 100], [/\b(technical director|technisch directeur)\b/i, 90],
  [/\b(vp|head|director|hoofd)\b.*\b(engineering|technology|tech|software|it|product(?! ?(marketing|marketeer|manager)))\b/i, 80],
  [/\b(vp|head|director|hoofd)\b.*\b(?<!business )development\b/i, 80],
  [/\b(lead|principal|staff)\b.*\b(developer|engineer|architect)\b/i, 60], [/\b(tech lead|it manager|it-manager)\b/i, 55],
];
const FOUNDER: [RegExp, number][] = [
  [/\b(ceo|chief executive|algemeen directeur|managing director)\b/i, 100], [/founder|oprichter/i, 90],
  // Alleen een kale "Director"/"Directeur" of eigenaar telt; "Content Director" of "Creative Director" niet.
  [/\b(owner|eigenaar|general manager|algemeen manager|managing partner|founding partner)\b/i, 60],
  [/^\s*(director|directeur|statutair directeur|partner)\s*$/i, 60], [/\b(coo|chief operating)\b/i, 50],
];
const score = (rules: [RegExp, number][], title: string) => Math.max(0, ...rules.filter(([re]) => re.test(title)).map(([, s]) => s));

export function roleScores(title?: string | null) {
  const t = title ?? "";
  return { tech: score(TECH, t), founder: score(FOUNDER, t) };
}

export function roleOf(title?: string | null): Role {
  const { tech, founder } = roleScores(title);
  // "Founder & CTO" = allebei; "Founder" met technische functie ook
  if (tech >= 80 && founder >= 90) return "founder_tech";
  if (tech >= 55 && tech >= founder - 20 && !/\b(ceo|chief executive)\b/i.test(title ?? "")) return "tech";
  if (founder >= 50) return "founder";
  if (tech >= 55) return "tech";
  return "other";
}

/** Kies per bedrijf de beste tech-persoon en de beste founder/CEO (verschillende mensen als het kan). Max 2. */
export function pickDecisionMakers<P extends { id: string; title?: string | null }>(people: P[]): P[] {
  const byTech = [...people].sort((a, b) => roleScores(b.title).tech - roleScores(a.title).tech);
  const tech = byTech.find((p) => roleScores(p.title).tech >= 55);
  const byFounder = [...people].filter((p) => p !== tech).sort((a, b) => roleScores(b.title).founder - roleScores(a.title).founder);
  const founder = byFounder.find((p) => roleScores(p.title).founder >= 50);
  return [tech, founder].filter(Boolean) as P[];
}

export const ROLE_LABEL: Record<string, string> = { founder: "founder/CEO", tech: "CTO/tech", founder_tech: "founder + CTO", other: "overig" };

/** Mensen-filters voor Apollo: breed genoeg om per bedrijf zowel de founder/CEO als de CTO te vinden. */
export const DECISION_MAKER_FILTERS = {
  person_seniorities: ["founder", "owner", "c_suite", "vp", "head", "director"],
  person_titles: ["CEO", "Founder", "Co-founder", "Oprichter", "Eigenaar", "Managing Director", "Algemeen directeur", "Directeur",
    "CTO", "Chief Technology Officer", "Technical Director", "Head of Engineering", "VP Engineering", "Head of Technology", "Head of Development", "Lead Developer", "IT Manager"],
};
