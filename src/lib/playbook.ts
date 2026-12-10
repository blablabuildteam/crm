/**
 * De outreach-methodiek als data: gedeeld door /playbook, het variantformulier en de checks.
 * Bron: Kyley Cheever-regels (via Ideabrowser), vertaald naar de vibe check van blablabuild.
 */

export const OFFER = process.env.NEXT_PUBLIC_OFFER ??
  "Vibe Check van blablabuild: we checken je (vaak snel of met AI gebouwde) app of portaal op lekken, vóórdat een klant, investeerder of aanvaller het doet. Vaste prijs vanaf €4.000, ±1 week, inclusief rapport, gesprek van een uur en hertest binnen 3 maanden. Testen pas na een getekende opdracht en toestemming. Instap: gratis zelfscan.";

/** Wat we wél en níet mogen gebruiken in koude outreach (zie docs/vibe-check/VOORWAARDEN_EN_PROCES.md in de site-repo). */
export const OUTREACH_GUARDRAILS = [
  "Alleen publieke signalen: stack uit Apollo, DNS-mailcheck (SPF/DMARC), launch, funding, vacatures.",
  "Nooit een kwetsbaarheid in hun app noemen of suggereren dat we iets getest hebben: geen test, ook geen 'even snel kijken', vóór de opdracht getekend is.",
  "Geen angst zaaien of dreigen ('we vonden lekken'). Nieuwsgierig en behulpzaam: een vraag, of iets weggeven.",
  "Het echte werk (pre-scan van de app) pas na een expliciet ja, met toestemming.",
];

export type FormatKey = "nine_word" | "bad_review" | "job_post" | "teardown" | "custom";

export const FORMATS: Record<FormatKey, { name: string; when: string; template: string; example: string; needs: string }> = {
  nine_word: {
    name: "De 9-woorden mail",
    when: "Je weet wat ze willen bereiken. Werkt het best bij een duidelijk doel of project.",
    template: "{{first_name}}, zijn jullie nog bezig met {{project}} in {{city}}?",
    example: "Sanne, wie heeft er naar het nieuwe klantportaal gekeken vóór livegang?",
    needs: "Naam + concreet project/doel + plek",
  },
  bad_review: {
    name: "De slechte review",
    when: "Er is publiek iets te zien: een klacht, een storing, of een DNS-instelling (DMARC p=none).",
    template: "Zag je review van {{competitor}}. Wij {{what_we_fixed}}. Nog steeds bezig met {{outcome}}?",
    example: "Op dit moment kan iedereen mail sturen die van @acme.nl lijkt te komen: jullie DMARC staat op p=none. Zal ik je de twee DNS-regels sturen?",
    needs: "Het publieke signaal (review, statuspagina, {{mail_finding}})",
  },
  job_post: {
    name: "De vacature",
    when: "Ze werven developers: ze bouwen actief, en hebben vaak geen security-specialist.",
    template: "Zag dat jullie een {{role}} zoeken. We hielpen net een team met {{problem}}. Interesse in wat werkte?",
    example: "Zag dat jullie een tweede full-stack developer zoeken. Wie kijkt er nu mee naar security van wat jullie zo snel bouwen?",
    needs: "Link naar de vacature",
  },
  teardown: {
    name: "Het gratis aanbod",
    when: "Geef iets weg: de DNS-fix, de zelfscan, of (alleen tier A, na een ja) een pre-scan met toestemming.",
    template: "{{observatie}}. Zal ik {{wat_je_weggeeft}} sturen?",
    example: "Jullie portaal draait op Supabase. Daar zien we vaak data in de publieke code die achter de login hoort. Zal ik je de zelfscan van 3 minuten sturen?",
    needs: "Een publiek signaal + iets dat je echt weggeeft. Nooit een test zonder toestemming.",
  },
  custom: {
    name: "Eigen format",
    when: "Als geen van de vier past. Houd je wél aan de regels.",
    template: "",
    example: "",
    needs: "–",
  },
};

export const RULES = [
  { key: "dont_fake_it", title: "Niet faken", text: "AI schrijft 'loved your recent post' voor iedereen. Nep-persoonlijk is de nieuwe spam. Personaliseer met echte, controleerbare dingen: naam, project, plek." },
  { key: "small_list", title: "Kleine lijst", text: "Mail alleen mensen die echt nodig hebben wat we doen. We blasten niet; we zoeken iemand om zaken mee te doen." },
  { key: "they_have_options", title: "Ze hebben opties", text: "Ze gebruiken al iets: een concurrent, een spreadsheet, een stagiair. Schrijf alsof je dat weet." },
  { key: "make_them_smile", title: "Laat ze glimlachen", text: "Geen stand-up. Eén zin die een smirk oplevert breekt het ijs sneller dan alles." },
  { key: "no_scrolling", title: "Niet scrollen", text: "Moeten ze scrollen, dan is het te lang. Hook eerst. Stel jezelf niet voor. Vraag om een reply, niet om een sale." },
] as const;

const FAKE_PHRASES = [
  /loved your (recent )?(post|article)/i, /hope (this|you).{0,20}(finds|well)/i, /i came across your (profile|company)/i,
  /ik hoop dat (deze|het)/i, /ik kwam (je|jullie|uw) (profiel|bedrijf)/i, /mooi(e)? (post|artikel)/i, /indruk(wekkend)?/i,
  /i wanted to reach out/i, /ik wilde (even )?contact/i, /quick question/i,
];
const SELF_INTRO = [/mijn naam is/i, /^ik ben \w+/im, /my name is/i, /i'?m \w+ (from|at|with)/i, /ik werk bij/i, /wij zijn (een|het)/i];

export type LintResult = { words: number; issues: { level: "error" | "warn"; text: string }[] };

/** Snelle, deterministische check (geen AI nodig). */
export function lintDraft(text: string, opts: { template?: boolean } = {}): LintResult {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const issues: LintResult["issues"] = [];
  if (!words) return { words, issues };
  if (words > 90) issues.push({ level: "error", text: `${words} woorden: te lang, ze moeten scrollen. Mik op < 75.` });
  else if (words > 75) issues.push({ level: "warn", text: `${words} woorden: kan korter.` });
  if (FAKE_PHRASES.some((r) => r.test(text))) issues.push({ level: "error", text: "Bevat een nep-persoonlijke / clichézin." });
  if (SELF_INTRO.some((r) => r.test(text))) issues.push({ level: "error", text: "Je stelt jezelf voor. Begin met hén." });
  const links = (text.match(/https?:\/\//g) ?? []).length;
  if (links > 1) issues.push({ level: "error", text: `${links} links: max 1, liefst 0 in de eerste mail (bezorging).` });
  if (/!/.test(text)) issues.push({ level: "warn", text: "Uitroepteken: klinkt als marketing." });
  if (/\b(innovatie[fv]e?|naadloos|synergie|game.?changer|oplossing(en)? op maat)\b/i.test(text)) issues.push({ level: "warn", text: "Marketingwoorden: schrijf zoals je praat." });
  if (!/\?/.test(text) && !(opts.template && /\{\{\s*vibe_hook\s*\}\}/.test(text))) issues.push({ level: "warn", text: "Geen vraag: vraag om een reply." });
  if (/(30|45|60) ?min/i.test(text) || /demo/i.test(text)) issues.push({ level: "warn", text: "Vraagt om een grote toezegging (demo/call). Vraag om een reply." });
  if (opts.template && !/\{\{\s*(first_name|vibe_hook)\s*\}\}/.test(text) && text.length > 0) issues.push({ level: "warn", text: "Geen {{first_name}} of {{vibe_hook}}: is dit wel persoonlijk?" });
  return { words, issues };
}
