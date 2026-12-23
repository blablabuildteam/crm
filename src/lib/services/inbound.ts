import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { WebsiteRequest } from "@/db/schema";
import { notifySlack, crmUrl } from "@/lib/slack";
import { newRefCode } from "@/lib/vars";
import { attributionLabel, fromGoogleAds } from "@/lib/attribution";
import { recordEvent, advanceStage } from "./events";
import { addFollowupTask } from "./tasks";
import { stopCompany } from "./stop";

const { contacts, companies } = schema;
const FREE_MAIL = /@(gmail|googlemail|hotmail|outlook|live|icloud|me|yahoo|ziggo|kpnmail|proton|protonmail)\./i;
const hostOf = (s?: string | null) => s?.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0].toLowerCase() || undefined;

/**
 * Aanvraag via blablabuild.com/vibe-check → CRM.
 * Koppelt aan het contact (via ?ref= of e-mail) of maakt bedrijf + contact aan, stopt lopende reeksen,
 * zet de fase op positief, maakt een taak en meldt het in Slack.
 */
export async function handleWebsiteRequest(input: Omit<WebsiteRequest, "at"> & { at?: string }) {
  const d = db();
  const email = input.email.trim().toLowerCase();
  const domain = hostOf(input.domain) ?? (!FREE_MAIL.test(email) ? email.split("@")[1] : undefined);
  const req: WebsiteRequest = { ...input, email, domain: domain ?? null, at: input.at ?? new Date().toISOString() };

  let [contact] = input.ref ? await d.select().from(contacts).where(eq(contacts.refCode, input.ref)).limit(1) : [];
  if (!contact) [contact] = await d.select().from(contacts).where(eq(contacts.email, email)).limit(1);
  let [company] = contact?.companyId ? await d.select().from(companies).where(eq(companies.id, contact.companyId)) : [];
  if (!company && domain) [company] = await d.select().from(companies).where(sql`lower(regexp_replace(${companies.domain}, '^www\\.', '')) = ${domain}`).limit(1);
  const isNew = !company;
  if (!company) [company] = await d.insert(companies).values({ name: domain ?? input.name, domain: domain ?? null, labels: ["bron:website"] }).returning();
  if (!contact) {
    const [first, ...rest] = input.name.trim().split(/\s+/);
    [contact] = await d.insert(contacts).values({
      companyId: company.id, email, emailStatus: "verified", firstName: first || null, lastName: rest.join(" ") || null, title: input.role ?? null,
      refCode: newRefCode(), lawfulBasis: "zelf aangevraagd via blablabuild.com/vibe-check",
    }).onConflictDoNothing().returning();
  }
  // Een latere aanvraag zonder klik-ID wist de eerdere advertentieklik niet.
  const previous = company.websiteRequest?.attribution;
  if (!fromGoogleAds(req.attribution) && fromGoogleAds(previous)) req.attribution = previous;
  const labels = fromGoogleAds(req.attribution) ? [...new Set([...company.labels, "bron:google-ads"])] : company.labels;
  await d.update(companies).set({ websiteRequest: req, labels, updatedAt: sql`now()` }).where(eq(companies.id, company.id));

  const ev = contact ? await recordEvent({ contactId: contact.id, type: "website_request", source: "website", externalId: input.leadId, payload: req }) : null;
  if (contact && !ev) return { duplicate: true, companyId: company.id };
  if (contact) {
    await stopCompany(contact.id, "replied");
    await advanceStage(contact.id, "positive");
  }

  const prescan = input.kind === "prescan";
  const title = prescan
    ? `Pre-scan aangevraagd: ${req.domain}${req.domainMatch ? "" : " · eerst eigenaarschap checken"}`
    : `Verkenningsgesprek inplannen met ${input.name}`;
  await addFollowupTask({
    contactId: contact?.id, companyId: company.id, title,
    body: [
      prescan ? (req.domainMatch
        ? "E-mailadres hoort bij het domein: je kunt de pre-scan (niveau 1) starten vanaf de bedrijfspagina of /vibe-checks."
        : "Let op: het e-mailadres hoort NIET bij het domein. Bevestig eerst dat deze persoon over de app gaat (bv. even mailen of bellen), vink dat aan en start dan.") : null,
      attributionLabel(req.attribution) && `Herkomst: ${attributionLabel(req.attribution)}`,
      input.message ? `Bericht: ${input.message}` : null,
      [input.built && `Gebouwd met: ${input.built}`, input.data && `Data: ${input.data}`, input.stage && `Fase: ${input.stage}`, input.risk && `Risico: ${input.risk}`].filter(Boolean).join(" · ") || null,
    ].filter(Boolean).join("\n"),
  });
  await notifySlack("vibecheck", `${prescan ? ":mag:" : ":telephone_receiver:"} *${prescan ? "Pre-scan aangevraagd" : "Gesprek aangevraagd"}* via de website: ${input.name} (${email})${req.domain ? ` · ${req.domain}` : ""}`, {
    Functie: input.role ?? null, Eigenaarschap: prescan ? (req.domainMatch ? "e-mail hoort bij domein" : "verifiëren") : null,
    Herkomst: attributionLabel(req.attribution), Risico: input.risk ?? null, Nieuw: isNew ? "ja, nog niet in het CRM" : "nee, stond er al in", Bericht: input.message?.slice(0, 300) ?? null,
  }, crmUrl(`/companies/${company.id}`));
  return { companyId: company.id, contactId: contact?.id, isNew };
}
