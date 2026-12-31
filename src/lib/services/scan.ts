import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ScanResult } from "@/db/schema";
import { notifySlack, crmUrl } from "@/lib/slack";
import { newRefCode } from "@/lib/vars";
import { recordEvent } from "./events";
import { recomputeCompany } from "./signals";
import { addFollowupTask } from "./tasks";
import { stopCompany } from "./stop";
import { isFreeMail, safeUrl } from "@/lib/domain";

const { contacts, companies, events } = schema;
const FREE_MAIL = { test: (email: string) => isFreeMail(email) };
const SEV = ["kritiek", "critical", "hoog", "high", "middel", "medium", "laag", "low", "info"];

export type ScanInput = {
  id?: string; ref?: string; email?: string; name?: string; domain?: string; url?: string;
  score?: number | string; grade?: string; summary?: string; reportUrl?: string;
  findings?: { severity?: string; title: string }[]; raw?: Record<string, unknown>;
};

const hostOf = (s?: string) => s?.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].toLowerCase() || undefined;

/** Koppelt een zelfscan-uitkomst aan contact/bedrijf, stopt de reeks, maakt een opvolgtaak en meldt het in Slack. */
export async function handleScanResult(input: ScanInput) {
  const d = db();
  const email = input.email?.trim().toLowerCase();
  const domain = hostOf(input.domain) ?? hostOf(input.url) ?? (email && !FREE_MAIL.test(email) ? email.split("@")[1] : undefined);

  let [contact] = input.ref ? await d.select().from(contacts).where(eq(contacts.refCode, input.ref)).limit(1) : [];
  if (!contact && email) [contact] = await d.select().from(contacts).where(eq(contacts.email, email)).limit(1);
  let [company] = contact?.companyId ? await d.select().from(companies).where(eq(companies.id, contact.companyId)) : [];
  if (!company && domain) [company] = await d.select().from(companies).where(sql`lower(regexp_replace(${companies.domain}, '^www\\.', '')) = ${domain}`).limit(1);
  const isNew = !contact && !company;
  if (!company && domain) [company] = await d.insert(companies).values({ name: domain, domain, labels: ["bron:zelfscan"] }).returning();
  if (!contact && email) {
    const [first, ...rest] = (input.name ?? "").trim().split(/\s+/);
    [contact] = await d.insert(contacts).values({ companyId: company?.id ?? null, email, emailStatus: "verified", firstName: first || null, lastName: rest.join(" ") || null, refCode: newRefCode(), lawfulBasis: "zelf aangevraagd (zelfscan)" })
      .onConflictDoNothing().returning();
  }

  const findings = [...(input.findings ?? [])].sort((a, b) => idx(a.severity) - idx(b.severity));
  const scan: ScanResult = { score: input.score ?? null, grade: input.grade ?? null, summary: input.summary ?? null, reportUrl: safeUrl(input.reportUrl), url: safeUrl(input.url) ?? input.url ?? null, findings: findings.slice(0, 25), raw: input.raw };
  // Zonder scan-id: één melding per persoon/domein per uur. Een tweede levering van dezelfde scan maakt geen tweede taak.
  const externalId = input.id ?? `${input.ref ?? email ?? domain}:${new Date().toISOString().slice(0, 13)}`;
  let fresh = true;
  if (contact) {
    fresh = !!(await recordEvent({ contactId: contact.id, type: "scan_completed", source: "zelfscan", externalId, payload: { ...scan, raw: undefined } }));
  } else if (company) {
    fresh = (await d.insert(events).values({ companyId: company.id, type: "scan_completed", source: "zelfscan", externalId, payload: { ...scan, raw: undefined } }).onConflictDoNothing().returning({ id: events.id })).length > 0;
  }
  if (!fresh) return { matched: !isNew, contactId: contact?.id ?? null, companyId: company?.id ?? null, duplicate: true };
  if (company) {
    await d.update(companies).set({ scan, scanAt: new Date(), updatedAt: sql`now()` }).where(eq(companies.id, company.id));
    await recomputeCompany(company.id);
  }
  if (contact) await stopCompany(contact.id, "scanned");

  const top = findings[0];
  const who = contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.email : null;
  await addFollowupTask({
    contactId: contact?.id, companyId: company?.id,
    title: `Opvolgen: zelfscan gedaan${input.score != null ? ` (score ${input.score})` : ""}`,
    body: [
      `Hoi ${contact?.firstName ?? ""},`.replace(" ,", ","),
      "",
      top ? `Je zelfscan liet zien: ${top.title.charAt(0).toLowerCase() + top.title.slice(1)}. Dat is ook het punt waar we in een vibe check het vaakst echte lekken vinden.` : "Dank voor het draaien van de zelfscan.",
      "",
      `Zullen we 20 minuten kijken wat dit voor ${company?.name ?? "jullie"} betekent?`,
    ].join("\n"),
  });
  const path = contact ? `/people/${contact.id}` : company ? `/companies/${company.id}` : "/today";
  await notifySlack("acquisitie", `🔎 *Zelfscan gedaan*${who ? ` door ${who}` : ""}${company ? ` (${company.name})` : ""}${isNew ? " · nieuwe inbound lead" : contact?.refCode && input.ref ? " · via outreach-link" : ""}`,
    { Score: input.score != null ? String(input.score) : input.grade, "Zwaarste punt": top ? `${top.severity ? `[${top.severity}] ` : ""}${top.title}` : null, Samenvatting: input.summary?.slice(0, 300), Rapport: input.reportUrl }, crmUrl(path));
  return { matched: !isNew, contactId: contact?.id ?? null, companyId: company?.id ?? null };
}

function idx(s?: string) {
  const i = SEV.indexOf((s ?? "").toLowerCase());
  return i < 0 ? SEV.length : i;
}
