export const MAX_STEPS = 6;

/** Angles = welke pijn spreken we aan. Eén angle per variant, zodat je ze tegen elkaar kunt testen. */
export const ANGLES: Record<string, { name: string; pain: string; who: string; trigger: string; example: string }> = {
  snel_gebouwd: {
    name: "Snel gebouwd, nooit gecheckt",
    pain: "App of portaal is snel (vaak met AI: Lovable, Cursor, Bolt) gebouwd; niemand heeft naar security gekeken.",
    who: "Founder, CTO, productowner",
    trigger: "moderne stack (Supabase/Firebase/Vercel), nieuwe app of subdomein, dev-vacatures",
    example: "Jullie portaal draait op Next.js met Supabase – snel live, knap. Weet je zeker dat er niks in de publieke code zit dat achter de login hoort?",
  },
  net_live: {
    name: "Net gelanceerd",
    pain: "Er is net iets live gegaan met echte klantdata; de eerste weken zijn het riskantst.",
    who: "Founder, CTO",
    trigger: "launch, nieuw product, Product Hunt, nieuw klantportaal",
    example: "Gefeliciteerd met de launch van het klantportaal. Wie heeft er vóór livegang met een aanvallersblik naar gekeken?",
  },
  due_diligence: {
    name: "Investeerder of klant vraagt erom",
    pain: "Na funding, bij een enterprise-klant of verzekering komt de vraag: is jullie app veilig? Dan wil je een rapport.",
    who: "CEO, CFO, CTO",
    trigger: "funding < 12 mnd, enterprise-klanten, NIS2-sector, verzekering",
    example: "Na een ronde komt meestal de vraag van investeerders of klanten: is de app getest? Hebben jullie daar al een rapport voor?",
  },
  mail_spoof: {
    name: "Iedereen kan mailen als jullie",
    pain: "Domein is spoofbaar (DMARC p=none/ontbreekt): risico op factuurfraude en phishing in jullie naam. Publiek in DNS te zien.",
    who: "CEO, finance, IT",
    trigger: "mail:spoofbaar (automatische DNS-check)",
    example: "Op dit moment kan iedereen mail versturen die van @acme.nl lijkt te komen: {{mail_finding}}. Zal ik je de twee DNS-regels sturen?",
  },
  geen_meldpunt: {
    name: "Waar meld je een lek?",
    pain: "Geen (geldige) security.txt: wie een lek in de app vindt, weet niet waar die het kan melden. Het NCSC raadt het aan; investeerders en grote klanten letten erop.",
    who: "CTO, founder",
    trigger: "securitytxt:ontbreekt / verlopen (publiek bestand, RFC 9116)",
    example: "Kleine check: {{securitytxt_finding}}. Zal ik je een voorbeeld sturen dat je zo kunt plaatsen?",
  },
  data_gevoelig: {
    name: "Gevoelige data, kleine club",
    pain: "Klant-, patiënt- of financiële data in een eigen tool, zonder security-team.",
    who: "Directeur, COO",
    trigger: "zorg, finance, recruitment, legal, vastgoed met eigen portaal",
    example: "Jullie klanten loggen in op een eigen portaal met hun gegevens. Wie checkt bij jullie of die data echt alleen achter de login staat?",
  },
  partner_bureau: {
    name: "Bureau: check vóór oplevering",
    pain: "Bureaus/freelancers bouwen snel met AI voor klanten en dragen het risico mee.",
    who: "Founder van het bureau",
    trigger: "agency/bureau met Next.js/Lovable/Webflow in de stack",
    example: "Jullie bouwen veel klantapps op Next.js. Doen jullie een securitycheck vóór oplevering? Wij draaien die white-label, met jullie logo op het rapport.",
  },
};

export const OFFERS: Record<string, { name: string; how: string }> = {
  vraag: { name: "Vraag om een reply", how: "Geen link, geen aanbod: alleen een vraag. Een 'ja' is een warme lead." },
  zelfscan: { name: "Gratis pre-scan", how: "Vraag of je de link mag sturen; de link ({{scan_link}}, aanvraagformulier op blablabuild.com/vibe-check) pas in een opvolging of DM. Rapport binnen een werkdag." },
  prescan: { name: "Pre-scan na ja", how: "Bied aan om (met toestemming) één ding te checken en terug te koppelen. Alleen tier A." },
  fix: { name: "Gratis fix", how: "Geef iets weg (bv. de DNS-regels). Daarna pas de vibe check." },
  partner: { name: "Partner/white-label", how: "Eén project gratis of met korting checken, daarna vaste afspraak." },
};
