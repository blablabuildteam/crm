import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { refreshSignals } from "./signals";
import { exclusionReason } from "@/lib/exclusions";
import { DECISION_MAKER_FILTERS, pickDecisionMakers, roleOf } from "@/lib/roles";

const { companies, contacts, targetGroupMembers, targetGroups, suppressions } = schema;

/**
 * Haalt bedrijven + beslissers uit Apollo op basis van de filters van een doelgroep
 * en zet ze in die doelgroep. Idempotent: bestaande records worden bijgewerkt.
 */
export async function sourceTargetGroup(targetGroupId: string, opts: { pages?: number; perPage?: number; people?: apollo.PeopleFilters; reveal?: boolean } = {}) {
  const d = db();
  const [group] = await d.select().from(targetGroups).where(eq(targetGroups.id, targetGroupId));
  if (!group) throw new Error("Doelgroep niet gevonden");
  const filters = group.apolloFilters ?? {};
  const peopleFilters: apollo.PeopleFilters = opts.people ?? (filters.people as apollo.PeopleFilters) ?? DECISION_MAKER_FILTERS;
  const companyFilters = { ...filters };
  delete (companyFilters as Record<string, unknown>).people;

  let companyCount = 0, contactCount = 0, revealed = 0, timedOut = false;
  const excluded: string[] = [];
  let total = group.apolloTotal, lastPage = group.sourcedPages;
  const groupLabel = group.label ? `groep:${group.label}` : null;
  const started = Date.now();
  // Verder waar de vorige run stopte, zodat elke klik nieuwe bedrijven oplevert.
  for (let page = group.sourcedPages + 1; page <= group.sourcedPages + (opts.pages ?? 1); page++) {
    // Vercel stopt de functie na 300 s: begin geen nieuwe pagina als de tijd bijna op is.
    if (Date.now() - started > 200_000) { timedOut = true; break; }
    const { organizations, pagination } = await apollo.searchCompanies(companyFilters, page, opts.perPage ?? 25);
    if (pagination?.total_entries != null) total = pagination.total_entries;
    if (!organizations.length) {
      await d.update(targetGroups).set({ apolloTotal: total }).where(eq(targetGroups.id, targetGroupId));
      break;
    }

    const idByOrg = new Map<string, string>();
    const idByName = new Map<string, string>();
    for (const o of organizations) {
      // Security-/pentestbedrijven nooit binnenhalen (geen credits, geen mail), en het domein blokkeren.
      const why = exclusionReason(o);
      if (why) {
        excluded.push(o.name);
        const dom = o.primary_domain?.toLowerCase();
        if (dom && !(await d.select({ id: suppressions.id }).from(suppressions).where(eq(suppressions.domain, dom)).limit(1)).length)
          await d.insert(suppressions).values({ domain: dom, reason: `uitgesloten: ${why}` });
        continue;
      }
      const [row] = await d.insert(companies).values({
        apolloOrgId: o.id, name: o.name, domain: o.primary_domain ?? null, industry: o.industry ?? null,
        employeeCount: o.estimated_num_employees ?? null, country: o.country ?? null, city: o.city ?? null,
        linkedinUrl: o.linkedin_url ?? null,
        enrichment: {
          description: o.short_description, keywords: o.keywords?.slice(0, 20),
          tech: (o.technology_names ?? o.current_technologies?.map((t) => t.name))?.slice(0, 25),
          founded: o.founded_year, revenue: o.annual_revenue_printed, funding: o.total_funding_printed,
          fundingStage: o.latest_funding_stage, lastFundingDate: o.latest_funding_round_date, website: o.website_url,
        },
      }).onConflictDoUpdate({
        target: companies.apolloOrgId,
        set: {
          name: o.name, employeeCount: o.estimated_num_employees ?? null, updatedAt: sql`now()`,
          enrichment: sql`coalesce(${companies.enrichment}, '{}'::jsonb) || ${JSON.stringify({
            tech: (o.technology_names ?? o.current_technologies?.map((t) => t.name))?.slice(0, 25),
            funding: o.total_funding_printed, fundingStage: o.latest_funding_stage, lastFundingDate: o.latest_funding_round_date,
          })}::jsonb`,
        },
      }).returning({ id: companies.id });
      idByOrg.set(o.id, row.id);
      idByName.set(o.name.trim().toLowerCase(), row.id);
      await d.insert(targetGroupMembers).values({ targetGroupId, companyId: row.id }).onConflictDoNothing();
      if (groupLabel) await d.update(companies).set({ labels: sql`array(select distinct unnest(${companies.labels} || array[${groupLabel}]::text[]) order by 1)` }).where(eq(companies.id, row.id));
      companyCount++;
    }

    // Publieke signalen: DNS-mailcheck, stack-labels en tier (geen request naar de website zelf)
    await refreshSignals([...idByOrg.values()]).catch((e) => console.error("[sourcing] signals", e));

    // Gratis zoeken (titels zichtbaar), dan per bedrijf alleen de CTO/tech en de founder/CEO kiezen,
    // en alléén die twee verrijken: dat scheelt Apollo-credits.
    const found: apollo.ApolloPerson[] = [];
    for (let pp = 1; pp <= 4; pp++) {
      const batch = await apollo.searchPeople([...idByOrg.keys()], peopleFilters, pp, 100);
      found.push(...batch);
      if (batch.length < 100) break;
    }
    const orgKey = (p: apollo.ApolloPerson) => idByOrg.get(p.organization_id ?? p.organization?.id ?? "") ?? idByName.get((p.organization?.name ?? "").trim().toLowerCase()) ?? "";
    const perCompany = new Map<string, apollo.ApolloPerson[]>();
    for (const p of found) { const k = orgKey(p); if (k) perCompany.set(k, [...(perCompany.get(k) ?? []), p]); }
    const chosen = [...perCompany.values()].flatMap((list) => pickDecisionMakers(list));
    const enriched = opts.reveal === false ? chosen : await apollo.enrichPeople(chosen.map((p) => p.id));
    if (opts.reveal !== false) revealed += enriched.filter((p) => p.email).length;
    const chosenCompany = new Map(chosen.map((p) => [p.id, orgKey(p)]));
    for (const p of enriched) {
      // api_search geeft geen organization_id terug (alleen de naam); bulk_match wel.
      const companyId = chosenCompany.get(p.id) || idByOrg.get(p.organization_id ?? p.organization?.id ?? "")
        || idByName.get((p.organization?.name ?? "").trim().toLowerCase()) || null;
      if (!companyId) continue;
      await d.insert(contacts).values({
        companyId, apolloPersonId: p.id, firstName: p.first_name ?? null, lastName: p.last_name ?? null,
        title: p.title ?? null, seniority: p.seniority ?? null, email: p.email ?? null, role: roleOf(p.title),
        emailStatus: p.email_status ?? null, linkedinUrl: p.linkedin_url ?? null,
        city: p.city ?? null, country: p.country ?? null, phone: p.phone_numbers?.[0]?.sanitized_number ?? null,
        apolloData: { headline: p.headline, departments: p.departments, subdepartments: p.subdepartments, twitter: p.twitter_url, photo: p.photo_url, history: p.employment_history?.slice(0, 5) },
        lawfulBasis: "gerechtvaardigd belang (B2B), zie README",
      }).onConflictDoUpdate({
        target: contacts.apolloPersonId,
        set: {
          email: p.email ?? null, emailStatus: p.email_status ?? null, title: p.title ?? null, role: roleOf(p.title),
          city: p.city ?? null, country: p.country ?? null,
          apolloData: { headline: p.headline, departments: p.departments, subdepartments: p.subdepartments, twitter: p.twitter_url, photo: p.photo_url, history: p.employment_history?.slice(0, 5) },
          updatedAt: sql`now()`,
        },
      });
      contactCount++;
    }
    // Voortgang per pagina opslaan: als de run halverwege stopt, gaat de volgende verder.
    lastPage = page;
    await d.update(targetGroups).set({ sourcedPages: page, apolloTotal: total }).where(eq(targetGroups.id, targetGroupId));
  }
  return { companyCount, contactCount, revealed, total, lastPage, timedOut, excluded };
}
