import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";

const { companies, contacts, targetGroupMembers, targetGroups } = schema;

/**
 * Haalt bedrijven + beslissers uit Apollo op basis van de filters van een doelgroep
 * en zet ze in die doelgroep. Idempotent: bestaande records worden bijgewerkt.
 */
export async function sourceTargetGroup(targetGroupId: string, opts: { pages?: number; perPage?: number; people?: apollo.PeopleFilters; reveal?: boolean } = {}) {
  const d = db();
  const [group] = await d.select().from(targetGroups).where(eq(targetGroups.id, targetGroupId));
  if (!group) throw new Error("Doelgroep niet gevonden");
  const filters = group.apolloFilters ?? {};
  const peopleFilters: apollo.PeopleFilters = opts.people ?? (filters.people as apollo.PeopleFilters) ?? {
    person_seniorities: ["founder", "owner", "c_suite", "head"],
  };
  const companyFilters = { ...filters };
  delete (companyFilters as Record<string, unknown>).people;

  let companyCount = 0, contactCount = 0;
  for (let page = 1; page <= (opts.pages ?? 1); page++) {
    const { organizations } = await apollo.searchCompanies(companyFilters, page, opts.perPage ?? 25);
    if (!organizations.length) break;

    const idByOrg = new Map<string, string>();
    for (const o of organizations) {
      const [row] = await d.insert(companies).values({
        apolloOrgId: o.id, name: o.name, domain: o.primary_domain ?? null, industry: o.industry ?? null,
        employeeCount: o.estimated_num_employees ?? null, country: o.country ?? null, city: o.city ?? null,
        linkedinUrl: o.linkedin_url ?? null,
        enrichment: { description: o.short_description, keywords: o.keywords?.slice(0, 15), tech: o.technology_names?.slice(0, 15) },
      }).onConflictDoUpdate({
        target: companies.apolloOrgId,
        set: { name: o.name, employeeCount: o.estimated_num_employees ?? null, updatedAt: sql`now()` },
      }).returning({ id: companies.id });
      idByOrg.set(o.id, row.id);
      await d.insert(targetGroupMembers).values({ targetGroupId, companyId: row.id }).onConflictDoNothing();
      companyCount++;
    }

    const people = await apollo.searchPeople([...idByOrg.keys()], peopleFilters, 1, 100);
    const enriched = opts.reveal === false ? people : await apollo.enrichPeople(people.map((p) => p.id));
    for (const p of enriched) {
      const companyId = idByOrg.get(p.organization_id ?? p.organization?.id ?? "") ?? null;
      await d.insert(contacts).values({
        companyId, apolloPersonId: p.id, firstName: p.first_name ?? null, lastName: p.last_name ?? null,
        title: p.title ?? null, seniority: p.seniority ?? null, email: p.email ?? null,
        emailStatus: p.email_status ?? null, linkedinUrl: p.linkedin_url ?? null,
        lawfulBasis: "gerechtvaardigd belang (B2B), zie README",
      }).onConflictDoUpdate({
        target: contacts.apolloPersonId,
        set: { email: p.email ?? null, emailStatus: p.email_status ?? null, title: p.title ?? null, updatedAt: sql`now()` },
      });
      contactCount++;
    }
  }
  return { companyCount, contactCount };
}
