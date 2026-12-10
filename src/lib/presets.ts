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
const DEV_JOBS = ["developer", "software engineer", "full stack", "frontend", "backend"];

export const PRESETS: Record<string, { name: string; why: string; angle: string; filters: () => Record<string, unknown> }> = {
  sweet_spot: {
    name: "Sweet spot · moderne stack + funding < 24 mnd",
    why: "Bouwt zichtbaar op Supabase/Firebase/Vercel/Lovable e.d. én haalde recent geld op: risico, budget en een reden om nu te kopen. ±620 beslissers NL. Begin hier.",
    angle: "due_diligence",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      currently_using_any_of_technology_uids: STACK,
      latest_funding_date_range: { min: monthsAgo(24), max: monthsAgo(0) },
      people: DECISION_MAKER_FILTERS,
    }),
  },
  vibe_coded: {
    name: "Gebouwd met Lovable/Replit · 2–200 fte",
    why: "Het meest letterlijke vibe-coding-signaal dat Apollo ziet. ±500 beslissers NL, ook kleine teams (budget checken).",
    angle: "snel_gebouwd",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: ["2,10", ...SIZE_10_200],
      currently_using_any_of_technology_uids: VIBE,
      people: DECISION_MAKER_FILTERS,
    }),
  },
  saas_funding: {
    name: "SaaS & platforms · funding < 24 mnd (elke stack)",
    why: "Eigen product + recent geld, ongeacht welke stack Apollo ziet. Vangt de apps achter een login die het stackfilter mist. ±1.600 beslissers.",
    angle: "due_diligence",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      q_organization_keyword_tags: SAAS,
      latest_funding_date_range: { min: monthsAgo(24), max: monthsAgo(0) },
      people: DECISION_MAKER_FILTERS,
    }),
  },
  saas_hiring: {
    name: "SaaS & platforms · zoekt nu developers (elke stack)",
    why: "Bouwt actief aan een eigen product (developer-vacature < 60 dagen), meestal zonder security-specialist. ±1.000 beslissers.",
    angle: "snel_gebouwd",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      q_organization_keyword_tags: SAAS,
      q_organization_job_titles: DEV_JOBS,
      organization_job_posted_at_range: { min: monthsAgo(2) },
      people: DECISION_MAKER_FILTERS,
    }),
  },
  sensitive_hiring: {
    name: "Gevoelige data · bouwt zelf (zorg, finance, HR, legal)",
    why: "Persoonsgegevens + eigen developers (vacature < 60 dagen). Een lek is hier direct een AVG-meldplicht. ±460 beslissers.",
    angle: "data_gevoelig",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: [...SIZE_10_200, "201,500"],
      q_organization_keyword_tags: SENSITIVE,
      q_organization_job_titles: DEV_JOBS,
      organization_job_posted_at_range: { min: monthsAgo(2) },
      people: DECISION_MAKER_FILTERS,
    }),
  },
  app_stack: {
    name: "Moderne stack · 10–200 fte (breed)",
    why: "Alles waar Apollo een moderne app-stack ziet, zonder trigger. ±7.500 beslissers: groot, dus de tier bepaalt de aanpak.",
    angle: "snel_gebouwd",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      currently_using_any_of_technology_uids: STACK,
      people: DECISION_MAKER_FILTERS,
    }),
  },
  data_sensitive: {
    name: "Gevoelige data · moderne stack",
    why: "Veel persoonsgegevens, eigen tooling op een moderne stack, geen security-team.",
    angle: "data_gevoelig",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: [...SIZE_10_200, "201,500"],
      currently_using_any_of_technology_uids: STACK,
      q_organization_keyword_tags: SENSITIVE,
      people: DECISION_MAKER_FILTERS,
    }),
  },
  agencies: {
    name: "Bureaus die met AI/no-code bouwen (partners)",
    why: "Eén bureau = tien klantapps. White-label vibe check als vast onderdeel van hun oplevering.",
    angle: "partner_bureau",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: ["2,10", "11,20", "21,50"],
      q_organization_keyword_tags: ["web development", "app development", "software development", "digital agency", "no-code", "webflow"],
      people: DECISION_MAKER_FILTERS,
    }),
  },
};
