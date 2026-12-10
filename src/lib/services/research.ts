import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { researchCompany, writeHook, type Research } from "@/lib/ai";
import { FORMATS, OFFER, lintDraft, type FormatKey } from "@/lib/playbook";

const { companies, contacts, targetGroups, targetGroupMembers } = schema;

/** Claude zet de Apollo-data om in feiten, triggers, een format-advies en disqualifiers. */
export async function runCompanyResearch(companyId: string) {
  const d = db();
  const [co] = await d.select().from(companies).where(eq(companies.id, companyId));
  if (!co) throw new Error("Bedrijf niet gevonden");
  const people = await d.select().from(contacts).where(eq(contacts.companyId, companyId)).limit(10);
  const [tg] = await d.select({ angle: targetGroups.angle }).from(targetGroupMembers)
    .innerJoin(targetGroups, eq(targetGroups.id, targetGroupMembers.targetGroupId)).where(eq(targetGroupMembers.companyId, companyId)).limit(1);
  const research = await researchCompany({
    offer: OFFER, targetGroupAngle: tg?.angle,
    company: { name: co.name, domain: co.domain, industry: co.industry, employees: co.employeeCount, city: co.city, country: co.country, apollo: co.enrichment, labels: co.labels, mail_check: co.mailCheck?.finding ?? null, trigger_door_mens: co.trigger, huidige_oplossing_door_mens: co.currentSolution, notities: co.notes },
    people: people.map((p) => ({ naam: `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim(), functie: p.title, seniority: p.seniority, stad: p.city, apollo: p.apolloData })),
  });
  await d.update(companies).set({ aiResearch: { ...research, at: new Date().toISOString() }, updatedAt: sql`now()` }).where(eq(companies.id, companyId));
  return research;
}

/**
 * Claude schrijft een hook + mail binnen de playbook-regels. Het concept wordt getoetst
 * (lint); bij harde fouten volgt één herschrijfronde met die feedback. Resultaat = concept,
 * pas na goedkeuring door een mens wordt het de echte hook.
 */
export async function draftHook(contactId: string, format?: FormatKey) {
  const d = db();
  const [row] = await d.select({ c: contacts, co: companies }).from(contacts)
    .leftJoin(companies, eq(contacts.companyId, companies.id)).where(eq(contacts.id, contactId));
  if (!row?.co) throw new Error("Contact zonder bedrijf");
  const { c, co } = row;
  const research = co.aiResearch as (Research & { at?: string }) | null;
  const fmt: FormatKey = format ?? research?.best_format ?? (co.triggerType === "hiring" ? "job_post" : co.triggerType === "review" ? "bad_review" : "nine_word");
  const input = {
    offer: OFFER, format: fmt, formatTemplate: FORMATS[fmt]?.template,
    person: { firstName: c.firstName, title: c.title, city: c.city },
    company: { name: co.name, city: co.city, industry: co.industry, trigger: co.trigger, triggerType: co.triggerType, currentSolution: co.currentSolution, facts: research?.facts, labels: co.labels, mail_check: co.mailCheck?.finding ?? null },
  };
  let draft = await writeHook(input);
  let lint = lintDraft(draft.email);
  const errors = lint.issues.filter((i) => i.level === "error");
  if (errors.length) {
    draft = await writeHook({ ...input, feedback: `Vorige versie brak de regels: ${errors.map((e) => e.text).join(" ")} Vorige versie: ${draft.email}` });
    lint = lintDraft(draft.email);
  }
  const issues = [
    ...lint.issues.map((i) => `${i.level === "error" ? "⛔" : "⚠️"} ${i.text}`),
    ...(draft.enough_context ? [] : ["⛔ Te weinig echte context: voeg eerst een trigger of huidige oplossing toe op het bedrijf."]),
    ...(draft.missing_info ? [`🔎 Checken: ${draft.missing_info}`] : []),
  ];
  const hookDraft = { hook: draft.hook, email: draft.email, format: fmt, facts_used: draft.facts_used, issues, at: new Date().toISOString() };
  await d.update(contacts).set({ hookDraft, updatedAt: sql`now()` }).where(eq(contacts.id, contactId));
  return hookDraft;
}

export async function approveHook(contactId: string, hook: string, by: string) {
  await db().update(contacts).set({ hook: hook.trim(), hookBy: by, hookAt: sql`now()`, updatedAt: sql`now()` }).where(eq(contacts.id, contactId));
}
