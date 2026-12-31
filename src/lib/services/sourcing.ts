import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListItem } from "@/db/schema";
import * as apollo from "@/lib/apollo";
import { refreshSignals } from "./signals";
import { factsFromFilters } from "@/lib/signals";
import { exclusionReason } from "@/lib/exclusions";
import { normDomain } from "@/lib/domain";
import { DECISION_MAKER_FILTERS, pickDecisionMakers, roleOf } from "@/lib/roles";

const { companies, contacts, targetGroupMembers, targetGroups, suppressions } = schema;

/**
 * Haalt bedrijven + beslissers uit Apollo op basis van de filters van een doelgroep
 * en zet ze in die doelgroep. Idempotent: bestaande records worden bijgewerkt.
 */
type Group = typeof targetGroups.$inferSelect;
type Extra = { trigger?: string; triggerUrl?: string; label?: string };

/**
 * Zet Apollo-organisaties in de doelgroep en haalt per bedrijf founder + CTO op (en onthult hun e-mail).
 * Gedeeld door filter-sourcing en lijst-import.
 */
async function ingestOrgs(group: Group, organizations: apollo.ApolloOrg[], opts: { people?: apollo.PeopleFilters; reveal?: boolean }, extra?: Map<string, Extra>) {
  const d = db();
  const filters = group.apolloFilters ?? {};
  const facts = factsFromFilters(filters);
  const peopleFilters: apollo.PeopleFilters = opts.people ?? (filters.people as apollo.PeopleFilters) ?? DECISION_MAKER_FILTERS;
  const groupLabel = group.label ? `groep:${group.label}` : null;
  let companyCount = 0, contactCount = 0, revealed = 0;
  const excluded: string[] = [];
  const idByOrg = new Map<string, string>();
  const idByName = new Map<string, string>();
  /** Alle bedrijven die in de doelgroep kwamen (ook klanten zonder personen-lookup), voor de lijststatus. */
  const linkedByOrg = new Map<string, string>();
  const skipped: string[] = [];
  const suppressedDomains = new Set((await d.select({ domain: suppressions.domain }).from(suppressions).where(isNotNull(suppressions.domain))).map((r) => r.domain!));
  for (const o of organizations) {
    const dom = normDomain(o.primary_domain) || null;
    // Security-/pentestbedrijven nooit binnenhalen (geen credits, geen mail), en het domein blokkeren.
    const why = exclusionReason(o);
    if (why) {
      excluded.push(o.name);
      if (dom) await suppressDomain(dom, `uitgesloten: ${why}`);
      continue;
    }
    // Geblokkeerd domein (klant, partner, concurrent, afgemeld): niet binnenhalen.
    if (dom && suppressedDomains.has(dom)) { skipped.push(o.name); continue; }
    // Staat dit bedrijf al in het CRM onder hetzelfde domein (website-aanvraag, zelfscan, handmatig)? Dan dat record
    // gebruiken in plaats van een dubbel bedrijf aan te maken.
    if (dom) {
      const [same] = await d.select({ id: companies.id, apolloOrgId: companies.apolloOrgId }).from(companies)
        .where(sql`lower(regexp_replace(${companies.domain}, '^www\.', '')) = ${dom}`).limit(1);
      if (same && same.apolloOrgId !== o.id) {
        if (!same.apolloOrgId && !(await d.select({ id: companies.id }).from(companies).where(eq(companies.apolloOrgId, o.id)).limit(1)).length)
          await d.update(companies).set({ apolloOrgId: o.id, updatedAt: sql`now()` }).where(eq(companies.id, same.id));
        else { await linkExisting(same.id); linkedByOrg.set(o.id, same.id); continue; }
      }
    }
    const x = extra?.get(o.id);
    const [row] = await d.insert(companies).values({
      apolloOrgId: o.id, name: o.name, domain: dom, industry: o.industry ?? null,
      employeeCount: o.estimated_num_employees ?? null, country: o.country ?? null, city: o.city ?? null,
      linkedinUrl: o.linkedin_url ?? null,
      ...(x?.trigger ? { trigger: x.trigger, triggerType: "media", triggerUrl: x.triggerUrl ?? null } : {}),
      enrichment: {
        description: o.short_description, keywords: o.keywords?.slice(0, 20),
        tech: (o.technology_names ?? o.current_technologies?.map((t) => t.name))?.slice(0, 25),
        founded: o.founded_year, revenue: o.annual_revenue_printed, funding: o.total_funding_printed,
        fundingStage: o.latest_funding_stage, lastFundingDate: o.latest_funding_round_date, website: o.website_url, ...facts,
      },
    }).onConflictDoUpdate({
      target: companies.apolloOrgId,
      set: {
        name: o.name, employeeCount: o.estimated_num_employees ?? null, updatedAt: sql`now()`,
        ...(x?.trigger ? { trigger: x.trigger, triggerType: "media", triggerUrl: x.triggerUrl ?? null } : {}),
        enrichment: sql`coalesce(${companies.enrichment}, '{}'::jsonb) || ${JSON.stringify({
          tech: (o.technology_names ?? o.current_technologies?.map((t) => t.name))?.slice(0, 25),
          funding: o.total_funding_printed, fundingStage: o.latest_funding_stage, lastFundingDate: o.latest_funding_round_date, ...facts,
        })}::jsonb`,
      },
    }).returning({ id: companies.id, stage: companies.stage });
    await linkExisting(row.id, x?.label);
    linkedByOrg.set(o.id, row.id);
    // Al klant of in gesprek: wel in de doelgroep, maar geen credits aan personen.
    if (!CUSTOMER_STAGES.includes(row.stage)) { idByOrg.set(o.id, row.id); idByName.set(o.name.trim().toLowerCase(), row.id); }
  }

  async function linkExisting(companyId: string, label?: string) {
    await d.insert(targetGroupMembers).values({ targetGroupId: group.id, companyId }).onConflictDoNothing();
    const add = [groupLabel, label].filter(Boolean) as string[];
    if (add.length) await d.update(companies).set({ labels: sql`array(select distinct unnest(${companies.labels} || ${`{${add.join(",")}}`}::text[]) order by 1)` }).where(eq(companies.id, companyId));
    companyCount++;
  }
  if (!idByOrg.size) return { companyCount, contactCount, revealed, excluded, skipped, idByOrg, linkedByOrg };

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
  // Wie al met e-mail in het CRM staat, niet opnieuw onthullen (scheelt credits bij een tweede doelgroep of opnieuw sourcen).
  const have = chosen.length ? new Set((await d.select({ id: contacts.apolloPersonId }).from(contacts)
    .where(and(inArray(contacts.apolloPersonId, chosen.map((p) => p.id)), isNotNull(contacts.email)))).map((x) => x.id)) : new Set<string | null>();
  const toReveal = chosen.filter((p) => !have.has(p.id));
  const enriched = opts.reveal === false ? toReveal : await apollo.enrichPeople(toReveal.map((p) => p.id));
  if (opts.reveal !== false) revealed += enriched.filter((p) => p.email).length;
  const chosenCompany = new Map(chosen.map((p) => [p.id, orgKey(p)]));
  const filled = new Set<string>();
  for (const p of enriched) {
    // api_search geeft geen organization_id terug (alleen de naam); bulk_match wel.
    const companyId = chosenCompany.get(p.id) || idByOrg.get(p.organization_id ?? p.organization?.id ?? "")
      || idByName.get((p.organization?.name ?? "").trim().toLowerCase()) || null;
    if (!companyId) continue;
    // bulk_match levert het volledige bedrijfsprofiel mee: gratis aanvullen wat de bedrijfszoeker niet gaf.
    const o = p.organization;
    // Het volledige profiel kan alsnog verraden dat het een security-bedrijf is: dan stoppen we hier.
    const lateWhy = o ? exclusionReason(o) : null;
    if (lateWhy) {
      if (!filled.has(companyId)) {
        filled.add(companyId);
        excluded.push(o?.name ?? "?");
        const [co] = await d.update(companies).set({ stage: "do_not_contact", labels: sql`array(select distinct unnest(${companies.labels} || '{uitgesloten:security}'::text[]) order by 1)`, updatedAt: sql`now()` })
          .where(eq(companies.id, companyId)).returning({ domain: companies.domain });
        if (co?.domain) await suppressDomain(normDomain(co.domain) ?? "", `uitgesloten: ${lateWhy}`);
      }
      continue;
    }
    if (o && !filled.has(companyId) && (o.estimated_num_employees || o.industry || o.keywords?.length)) {
      filled.add(companyId);
      await d.update(companies).set({
        employeeCount: o.estimated_num_employees ?? null, industry: o.industry ?? null, city: o.city ?? null, country: o.country ?? null,
        enrichment: sql`coalesce(${companies.enrichment}, '{}'::jsonb) || ${JSON.stringify(Object.fromEntries(Object.entries({
          description: o.short_description, keywords: o.keywords?.slice(0, 20),
          tech: (o.technology_names ?? o.current_technologies?.map((t) => t.name))?.slice(0, 25),
          founded: o.founded_year, revenue: o.annual_revenue_printed, funding: o.total_funding_printed,
          fundingStage: o.latest_funding_stage, lastFundingDate: o.latest_funding_round_date,
        }).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length))))}::jsonb`,
      }).where(eq(companies.id, companyId));
    }
    const apolloData = { headline: p.headline, departments: p.departments, subdepartments: p.subdepartments, twitter: p.twitter_url, photo: p.photo_url, history: p.employment_history?.slice(0, 5) };
    await d.insert(contacts).values({
      companyId, apolloPersonId: p.id, firstName: p.first_name ?? null, lastName: p.last_name ?? null,
      title: p.title ?? null, seniority: p.seniority ?? null, email: p.email ?? null, role: roleOf(p.title),
      emailStatus: p.email_status ?? null, linkedinUrl: p.linkedin_url ?? null,
      city: p.city ?? null, country: p.country ?? null, phone: p.phone_numbers?.[0]?.sanitized_number ?? null,
      apolloData, lawfulBasis: "gerechtvaardigd belang (B2B), zie README",
    }).onConflictDoUpdate({
      target: contacts.apolloPersonId,
      set: {
        email: p.email ?? null, emailStatus: p.email_status ?? null, title: p.title ?? null, role: roleOf(p.title),
        city: p.city ?? null, country: p.country ?? null, apolloData, updatedAt: sql`now()`,
      },
    });
    contactCount++;
  }
  return { companyCount, contactCount, revealed, excluded, skipped, idByOrg, linkedByOrg };
}

const CUSTOMER_STAGES = ["positive", "vibe_check", "proposal", "won", "lost", "do_not_contact"];

async function suppressDomain(domain: string, reason: string) {
  const d = db();
  if (!domain || (await d.select({ id: suppressions.id }).from(suppressions).where(eq(suppressions.domain, domain)).limit(1)).length) return;
  await d.insert(suppressions).values({ domain, reason });
}

/**
 * Haalt bedrijven + beslissers uit Apollo op basis van de filters van een doelgroep
 * en zet ze in die doelgroep. Idempotent: bestaande records worden bijgewerkt.
 */
export async function sourceTargetGroup(targetGroupId: string, opts: { pages?: number; perPage?: number; people?: apollo.PeopleFilters; reveal?: boolean } = {}) {
  const d = db();
  const [group] = await d.select().from(targetGroups).where(eq(targetGroups.id, targetGroupId));
  if (!group) throw new Error("Doelgroep niet gevonden");
  if (group.importList) return sourceFromList(group, opts);
  const companyFilters = { ...(group.apolloFilters ?? {}) };
  delete (companyFilters as Record<string, unknown>).people;

  let companyCount = 0, contactCount = 0, revealed = 0, timedOut = false;
  const excluded: string[] = [];
  let total = group.apolloTotal, lastPage = group.sourcedPages ?? 0;
  const started = Date.now();
  // Verder waar de vorige run stopte, zodat elke klik nieuwe bedrijven oplevert.
  // Groepen van vóór het bijhouden van pagina's: schat de positie uit het aantal bedrijven.
  // "Opnieuw beginnen" zet 0 (echt vanaf pagina 1); null betekent: nooit bijgehouden.
  let start = group.sourcedPages;
  if (start == null) {
    const [{ n }] = await d.select({ n: sql<number>`count(*)::int` }).from(targetGroupMembers).where(eq(targetGroupMembers.targetGroupId, targetGroupId));
    start = Math.floor(n / (opts.perPage ?? 25));
  }
  for (let page = start + 1; page <= start + (opts.pages ?? 1); page++) {
    // Vercel stopt de functie na 300 s: begin geen nieuwe pagina als de tijd bijna op is.
    if (Date.now() - started > 200_000) { timedOut = true; break; }
    const { organizations, pagination } = await apollo.searchCompanies(companyFilters, page, opts.perPage ?? 25);
    if (pagination?.total_entries != null) total = pagination.total_entries;
    if (!organizations.length) {
      await d.update(targetGroups).set({ apolloTotal: total }).where(eq(targetGroups.id, targetGroupId));
      break;
    }
    const r = await ingestOrgs(group, organizations, opts);
    companyCount += r.companyCount; contactCount += r.contactCount; revealed += r.revealed; excluded.push(...r.excluded);
    // Voortgang per pagina opslaan: als de run halverwege stopt, gaat de volgende verder.
    lastPage = page;
    await d.update(targetGroups).set({ sourcedPages: page, apolloTotal: total }).where(eq(targetGroups.id, targetGroupId));
  }
  return { companyCount, contactCount, revealed, total, lastPage, timedOut, excluded };
}

const norm = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").replace(/\b(b\.?v\.?|n\.?v\.?|bv|holding|group|the)\b/g, "").replace(/[^a-z0-9]/g, "");
const looksLikeDomain = (q: string) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/.*)?$/i.test(q.trim()) && !/\s/.test(q.trim());

/** Zoekt één bedrijf op domein (exact) of naam (beste NL-treffer). */
async function findOrg(q: string): Promise<{ org: apollo.ApolloOrg | null; exact: boolean }> {
  if (looksLikeDomain(q)) {
    const dom = q.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const { organizations } = await apollo.searchCompanies({ q_organization_domains_list: [dom] }, 1, 1);
    return { org: organizations[0] ?? null, exact: true };
  }
  for (const filters of [{ q_organization_name: q, organization_locations: ["Netherlands"] }, { q_organization_name: q }]) {
    const { organizations } = await apollo.searchCompanies(filters, 1, 5);
    if (!organizations.length) continue;
    const hit = organizations.find((o) => norm(o.name) === norm(q));
    return { org: hit ?? organizations[0], exact: !!hit };
  }
  return { org: null, exact: false };
}

/** Lijst-doelgroep: per klik de volgende `pages × 25` open regels opzoeken en binnenhalen. */
async function sourceFromList(group: Group, opts: { pages?: number; people?: apollo.PeopleFilters; reveal?: boolean }) {
  const d = db();
  const list = [...(group.importList ?? [])];
  const todo = list.map((it, i) => ({ it, i })).filter(({ it }) => it.status === "open").slice(0, (opts.pages ?? 1) * 25);
  const started = Date.now();
  const orgs: apollo.ApolloOrg[] = [];
  const extra = new Map<string, Extra>();
  const rowOf = new Map<string, number[]>();
  let timedOut = false;
  for (const { it, i } of todo) {
    if (Date.now() - started > 120_000) { timedOut = true; break; }
    const { org, exact } = await findOrg(it.q);
    if (!org) { list[i] = { ...it, status: "not_found" }; continue; }
    // Alleen een gelijkende naam: eerst laten bevestigen, anders onthullen we credits op het verkeerde bedrijf.
    const sure = exact || (it.confirmed && (!it.matchedDomain || it.matchedDomain === org.primary_domain));
    list[i] = { ...it, matched: org.name, matchedDomain: org.primary_domain, exact, status: sure ? "open" : "review" };
    if (!sure) continue;
    if (!rowOf.has(org.id)) orgs.push(org);
    rowOf.set(org.id, [...(rowOf.get(org.id) ?? []), i]);
    extra.set(org.id, { trigger: it.hook, triggerUrl: it.url });
  }
  const r = await ingestOrgs(group, orgs, opts, extra);
  for (const [orgId, idxs] of rowOf) for (const i of idxs) {
    const companyId = r.linkedByOrg.get(orgId);
    list[i] = { ...list[i], status: companyId ? "found" : "excluded", companyId };
  }
  await d.update(targetGroups).set({ importList: list, apolloTotal: list.length }).where(eq(targetGroups.id, group.id));
  return { companyCount: r.companyCount, contactCount: r.contactCount, revealed: r.revealed, total: list.length, lastPage: 0, timedOut, excluded: r.excluded };
}

/** Plakt regels "bedrijf of domein ; haakje ; link" om naar lijst-items. */
export function parseList(text: string): ListItem[] {
  const seen = new Set<string>();
  const out: ListItem[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [q, hook, url] = line.split(/\t|;|\|/).map((x) => x?.trim());
    if (!q || seen.has(q.toLowerCase())) continue;
    seen.add(q.toLowerCase());
    out.push({ q, hook: hook || undefined, url: url && /^https?:\/\//.test(url) ? url : undefined, status: "open" });
  }
  return out;
}
