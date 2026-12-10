import { DECISION_MAKER_FILTERS } from "@/lib/roles";

/**
 * Zoekrecepten voor Apollo (Organization Search + People filters).
 * Filters getest met de gratis people-search (dec 2026): tech-uids, latest_funding_date_range,
 * q_organization_job_titles en organization_job_posted_at_range werken.
 */
const monthsAgo = (m: number) => new Date(Date.now() - m * 30 * 864e5).toISOString().slice(0, 10);
const NL = ["Netherlands"];
const SIZE_10_200 = ["11,20", "21,50", "51,100", "101,200"];
/**
 * Getest in Apollo (dec 2026): deze uids werken; "bubble", "bolt", "clerk", "next_js" en "node_js" niet.
 * Let op: Apollo ziet alleen wat op de publieke website draait. Een app achter een login (app.bedrijf.nl)
 * op een WordPress-site valt erbuiten, dus stack is een plus en geen eis: zie de brede recepten.
 */
const STACK = ["supabase", "firebase", "vercel", "netlify", "nextjs", "lovable", "replit", "render", "railway", "heroku", "auth0"];
const VIBE = ["lovable", "replit"];
const SAAS = ["saas", "software", "platform", "marketplace", "mobile app", "web app"];
const SENSITIVE = ["healthtech", "fintech", "insurtech", "legaltech", "hr tech", "recruitment software", "healthcare", "financial services"];
const AI = ["artificial intelligence", "generative ai", "ai", "machine learning", "llm"];
const F24 = () => ({ latest_funding_date_range: { min: monthsAgo(24), max: monthsAgo(0) } });
const HIRING = () => ({ q_organization_job_titles: DEV_JOBS, organization_job_posted_at_range: { min: monthsAgo(2) } });
const base = (sizes = SIZE_10_200) => ({ organization_locations: NL, organization_num_employees_ranges: sizes, people: DECISION_MAKER_FILTERS });
const DEV_JOBS = ["developer", "software engineer", "full stack", "frontend", "backend"];

export type PresetCat = "trigger" | "sector" | "stack" | "partner";
export const PRESET_CATS: Record<PresetCat, { name: string; why: string }> = {
  trigger: { name: "Met een reden om nu te kopen", why: "Funding of developer-vacatures: hier begin je. Budget en timing zijn er." },
  sector: { name: "Per sector (gevoelige data)", why: "Eigen sectorbericht: de pijn verschilt per sector (AVG, toezichthouder, klantdata)." },
  stack: { name: "Op stack (breed)", why: "Wat Apollo op de website ziet. Groot, dus de tier bepaalt hoeveel moeite je erin steekt." },
  partner: { name: "Partners", why: "Ander spoor en ander bericht: één bureau brengt tien klantapps mee." },
};

type Preset = {
  name: string; why: string; angle: string; cat: PresetCat;
  /** Label dat elk bedrijf uit deze groep krijgt (groep:<label>), zodat je groepen kunt combineren en filteren. */
  label: string;
  /** Aantal beslissers (founder/CEO + CTO) in Apollo, gemeten dec 2026. Bedrijven ≈ de helft. */
  approx: number;
  filters: () => Record<string, unknown>;
};

/** Gemeten met de gratis people-search (dec 2026), NL. Volgorde = aanbevolen volgorde binnen een categorie. */
export const PRESETS: Record<string, Preset> = {
  sweet_spot: {
    cat: "trigger", label: "sweet-spot", approx: 620, angle: "due_diligence",
    name: "Sweet spot · moderne stack + funding < 24 mnd",
    why: "Bouwt zichtbaar op Supabase/Firebase/Vercel/Lovable én haalde recent geld op: risico, budget en een reden om nu te kopen. Begin hier.",
    filters: () => ({ ...base(), currently_using_any_of_technology_uids: STACK, ...F24() }),
  },
  saas_funding: {
    cat: "trigger", label: "saas-funding", approx: 1630, angle: "due_diligence",
    name: "SaaS & platforms · funding < 24 mnd",
    why: "Eigen product + recent geld, ongeacht de stack. Vangt de apps achter een login die het stackfilter mist.",
    filters: () => ({ ...base(), q_organization_keyword_tags: SAAS, ...F24() }),
  },
  ai_funding: {
    cat: "trigger", label: "ai-funding", approx: 690, angle: "snel_gebouwd",
    name: "AI-startups · funding < 24 mnd",
    why: "Bouwen het snelst van iedereen, vaak met AI-tools, en hebben API-keys en klantdata in hun app. Investeerders vragen naar security.",
    filters: () => ({ ...base(), q_organization_keyword_tags: AI, ...F24() }),
  },
  saas_hiring: {
    cat: "trigger", label: "saas-hiring", approx: 1000, angle: "snel_gebouwd",
    name: "SaaS & platforms · zoekt nu developers",
    why: "Bouwt actief aan een eigen product (vacature < 60 dagen), meestal zonder security-specialist.",
    filters: () => ({ ...base(), q_organization_keyword_tags: SAAS, ...HIRING() }),
  },
  ai_hiring: {
    cat: "trigger", label: "ai-hiring", approx: 400, angle: "snel_gebouwd",
    name: "AI-startups · zoekt nu developers",
    why: "AI-bedrijf dat nu uitbreidt: veel nieuwe code, weinig tijd voor security.",
    filters: () => ({ ...base(), q_organization_keyword_tags: AI, ...HIRING() }),
  },
  vibe_coded: {
    cat: "trigger", label: "vibe-coded", approx: 500, angle: "snel_gebouwd",
    name: "Gebouwd met Lovable/Replit · 2–200 fte",
    why: "Het meest letterlijke vibe-coding-signaal dat Apollo ziet. Ook kleine teams: check of €4k past.",
    filters: () => ({ ...base(["2,10", ...SIZE_10_200]), currently_using_any_of_technology_uids: VIBE }),
  },
  scaleup_hiring: {
    cat: "trigger", label: "scaleup-hiring", approx: 450, angle: "due_diligence",
    name: "Scale-ups 201–500 fte · SaaS + developer-vacatures",
    why: "Groter budget, enterprise-klanten die om rapporten vragen. Vaak wél security-mensen: richt je op de CTO.",
    filters: () => ({ ...base(["201,500"]), q_organization_keyword_tags: SAAS, ...HIRING() }),
  },
  sensitive_hiring: {
    cat: "sector", label: "gevoelig-hiring", approx: 460, angle: "data_gevoelig",
    name: "Gevoelige data · bouwt zelf (zorg, finance, HR, legal)",
    why: "Persoonsgegevens + eigen developers (vacature < 60 dagen). Een lek is hier direct een AVG-meldplicht.",
    filters: () => ({ ...base([...SIZE_10_200, "201,500"]), q_organization_keyword_tags: SENSITIVE, ...HIRING() }),
  },
  healthtech: {
    cat: "sector", label: "healthtech", approx: 1190, angle: "data_gevoelig",
    name: "Healthtech & e-health",
    why: "Medische gegevens zijn bijzondere persoonsgegevens: zwaarste AVG-categorie. Zorginstellingen vragen om bewijs (NEN 7510).",
    filters: () => ({ ...base(), q_organization_keyword_tags: ["healthtech", "digital health", "ehealth", "health tech"] }),
  },
  fintech: {
    cat: "sector", label: "fintech", approx: 1410, angle: "due_diligence",
    name: "Fintech, payments & insurtech",
    why: "Geld en financiële data; DORA en banken als partner stellen eisen. Security-vraag komt bij elke partnerdeal.",
    filters: () => ({ ...base(), q_organization_keyword_tags: ["fintech", "payments", "insurtech"] }),
  },
  hr_tech: {
    cat: "sector", label: "hr-tech", approx: 570, angle: "data_gevoelig",
    name: "HR- & recruitmenttech",
    why: "Cv's, BSN's, salarissen: veel persoonsgegevens in eigen platforms, vaak snel gebouwd.",
    filters: () => ({ ...base(), q_organization_keyword_tags: ["hr tech", "recruitment software", "recruitment platform", "hr software"] }),
  },
  edtech: {
    cat: "sector", label: "edtech", approx: 2010, angle: "data_gevoelig",
    name: "Edtech & e-learning",
    why: "Gegevens van leerlingen (vaak minderjarigen); scholen en besturen vragen om een privacy- en securityverhaal.",
    filters: () => ({ ...base(), q_organization_keyword_tags: ["edtech", "e-learning", "education technology"] }),
  },
  marketplaces: {
    cat: "sector", label: "marketplace", approx: 1020, angle: "snel_gebouwd",
    name: "Marktplaatsen & platforms met accounts",
    why: "Twee kanten met accounts, berichten en betalingen: veel rechten-logica, veel kans op lekken tussen gebruikers.",
    filters: () => ({ ...base(), q_organization_keyword_tags: ["marketplace", "platform marketplace", "online marketplace"] }),
  },
  portals: {
    cat: "sector", label: "klantportaal", approx: 505, angle: "data_gevoelig",
    name: "Bedrijven met een klantportaal",
    why: "Klanten loggen in en zien hun eigen gegevens. Precies waar een lek tussen accounts ontstaat.",
    filters: () => ({ ...base(), q_organization_keyword_tags: ["customer portal", "client portal", "self service portal", "member portal", "klantportaal"] }),
  },
  payments: {
    cat: "stack", label: "stripe", approx: 1120, angle: "due_diligence",
    name: "Verwerkt betalingen (Stripe)",
    why: "Stripe op de site: echte klanten die betalen, dus echte accounts en klantdata.",
    filters: () => ({ ...base(), currently_using_any_of_technology_uids: ["stripe"] }),
  },
  app_stack: {
    cat: "stack", label: "moderne-stack", approx: 7500, angle: "snel_gebouwd",
    name: "Moderne stack · 10–200 fte (breed)",
    why: "Alles waar Apollo een moderne app-stack ziet, zonder trigger. Groot, dus de tier bepaalt de aanpak.",
    filters: () => ({ ...base(), currently_using_any_of_technology_uids: STACK }),
  },
  data_sensitive: {
    cat: "stack", label: "gevoelig-stack", approx: 940, angle: "data_gevoelig",
    name: "Gevoelige data · moderne stack",
    why: "Persoonsgegevens in eigen tooling op een moderne stack, geen security-team.",
    filters: () => ({ ...base([...SIZE_10_200, "201,500"]), currently_using_any_of_technology_uids: STACK, q_organization_keyword_tags: SENSITIVE }),
  },
  agencies: {
    cat: "partner", label: "bureau", approx: 3890, angle: "partner_bureau",
    name: "Bureaus die met AI/no-code bouwen (partners)",
    why: "Eén bureau = tien klantapps. White-label vibe check als vast onderdeel van hun oplevering.",
    filters: () => ({ ...base(["2,10", "11,20", "21,50"]), q_organization_keyword_tags: ["web development", "app development", "software development", "digital agency", "no-code", "webflow"] }),
  },
};

/** Apollo-kosten van sourcen: alleen de founder + CTO per bedrijf worden verrijkt (1 e-mail-credit per persoon). */
export const CREDITS_PER_COMPANY = 2;
export const COMPANIES_PER_PAGE = 25;
