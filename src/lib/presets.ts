/**
 * Zoekrecepten voor Apollo (Organization Search + People filters).
 * Filters getest met de gratis people-search (dec 2026): tech-uids, latest_funding_date_range,
 * q_organization_job_titles en organization_job_posted_at_range werken.
 */
const monthsAgo = (m: number) => new Date(Date.now() - m * 30 * 864e5).toISOString().slice(0, 10);
const NL = ["Netherlands"];
const SIZE_10_200 = ["11,20", "21,50", "51,100", "101,200"];
/** Getest in Apollo (dec 2026): deze uids werken; "bubble" en "next_js" niet. */
const STACK = ["supabase", "firebase", "vercel", "netlify", "nextjs"];

export const PRESETS: Record<string, { name: string; why: string; angle: string; filters: () => Record<string, unknown> }> = {
  sweet_spot: {
    name: "Sweet spot · moderne stack + net opgehaald",
    why: "Bouwt met Supabase/Firebase/Vercel/Next.js én funding < 12 mnd: risico, budget en een reden om nu te kopen. Klein (±200 beslissers NL), dus maatwerk. Begin hier.",
    angle: "due_diligence",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      currently_using_any_of_technology_uids: STACK,
      latest_funding_date_range: { min: monthsAgo(12), max: monthsAgo(0) },
      people: { person_seniorities: ["founder", "c_suite"], person_titles: ["CTO", "CEO", "Founder", "Co-founder"] },
    }),
  },
  stack_hiring: {
    name: "Moderne stack + zoekt nu developers",
    why: "Bouwt actief (developer-vacature < 60 dagen) op een moderne stack, zonder security-specialist. ±200 beslissers NL.",
    angle: "snel_gebouwd",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      currently_using_any_of_technology_uids: STACK,
      q_organization_job_titles: ["developer", "software engineer", "full stack"],
      organization_job_posted_at_range: { min: monthsAgo(2) },
      people: { person_seniorities: ["founder", "c_suite", "head"], person_titles: ["CTO", "Head of Engineering", "Founder"] },
    }),
  },
  app_stack: {
    name: "SaaS & apps NL · 10–200 fte · moderne stack",
    why: "Bouwen snel met Supabase/Firebase/Vercel; precies waar de vibe check lekken vindt. Hoogste fit.",
    angle: "snel_gebouwd",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      currently_using_any_of_technology_uids: STACK,
      people: { person_seniorities: ["founder", "owner", "c_suite", "head"], person_titles: ["CTO", "Founder", "Co-founder", "Head of Engineering", "Head of Product"] },
    }),
  },
  funding: {
    name: "Net opgehaald · funding < 12 mnd",
    why: "Investeerders en grote klanten vragen nu om een securityrapport. Budget is er.",
    angle: "due_diligence",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      latest_funding_date_range: { min: monthsAgo(12), max: monthsAgo(0) },
      people: { person_seniorities: ["founder", "c_suite"], person_titles: ["CEO", "CTO", "CFO", "Founder"] },
    }),
  },
  hiring_devs: {
    name: "Bouwen nu · developer-vacatures (60 dagen)",
    why: "Wie developers zoekt, bouwt actief en heeft vaak geen security-specialist.",
    angle: "snel_gebouwd",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: SIZE_10_200,
      q_organization_job_titles: ["developer", "software engineer", "full stack", "frontend", "backend"],
      organization_job_posted_at_range: { min: monthsAgo(2) },
      people: { person_seniorities: ["founder", "c_suite", "head"], person_titles: ["CTO", "Head of Engineering", "Founder"] },
    }),
  },
  data_sensitive: {
    name: "Gevoelige data · eigen klantportaal (zorg, finance, recruitment, legal)",
    why: "Veel persoonsgegevens, eigen tooling, geen security-team. Een lek is hier direct een AVG-meldplicht.",
    angle: "data_gevoelig",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: ["21,50", "51,100", "101,200", "201,500"],
      currently_using_any_of_technology_uids: STACK,
      q_organization_keyword_tags: ["healthtech", "fintech", "insurtech", "legaltech", "hr tech", "recruitment software", "healthcare", "financial services"],
      people: { person_seniorities: ["owner", "founder", "c_suite"], person_titles: ["CEO", "Directeur", "COO", "CTO", "IT Manager"] },
    }),
  },
  agencies: {
    name: "Bureaus die met AI/no-code bouwen (partners)",
    why: "Eén bureau = tien klantapps. White-label vibe check als vast onderdeel van hun oplevering.",
    angle: "partner_bureau",
    filters: () => ({
      organization_locations: NL, organization_num_employees_ranges: ["2,10", "11,20", "21,50"],
      q_organization_keyword_tags: ["web development", "app development", "software development", "digital agency", "no-code", "webflow"],
      people: { person_seniorities: ["founder", "owner"], person_titles: ["Founder", "Owner", "Eigenaar", "Directeur"] },
    }),
  },
};
