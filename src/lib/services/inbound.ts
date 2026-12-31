import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { WebsiteRequest } from "@/db/schema";
import { notifySlack, crmUrl } from "@/lib/slack";
import { newRefCode } from "@/lib/vars";
import { attributionLabel, fromGoogleAds } from "@/lib/attribution";
import { human, isOpenRequest } from "@/lib/requests";
import { recordEvent, advanceStage } from "./events";
import { addFollowupTask } from "./tasks";
import { stopCompany } from "./stop";
import { emailMatchesDomain, isFreeMail } from "@/lib/domain";

const { contacts, companies } = schema;
const FREE_MAIL = { test: (email: string) => isFreeMail(email) };
/** Hosting waar iedereen een subdomein heeft: daar zegt het hoofddomein niets over het bedrijf. */
const SHARED_HOST = /(^|\.)(vercel\.app|netlify\.app|lovable\.app|lovableproject\.com|bolt\.host|replit\.app|repl\.co|web\.app|firebaseapp\.com|herokuapp\.com|pages\.dev|workers\.dev|github\.io|onrender\.com|fly\.dev|azurewebsites\.net|base44\.app)$/;
/** app.klant.acme.nl → [klant.acme.nl, acme.nl] */
const parents = (d?: string) => (!d || SHARED_HOST.test(d) ? [] : d.split(".").slice(1, -1).map((_, i) => d.split(".").slice(i + 1).join(".")));

/** Tekst van bezoekers mag in Slack niemand pingen en geen links maken. */
const slackSafe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
  // Of het e-mailadres bij het domein hoort, rekenen we zelf (de website kan zich vergissen): dat bepaalt of we mogen scannen.
  const domainMatch = input.domain ? emailMatchesDomain(email, hostOf(input.domain)) : (input.domainMatch ?? null);
  const at = input.at && !Number.isNaN(new Date(input.at).getTime()) ? new Date(input.at).toISOString() : new Date().toISOString();
  const req: WebsiteRequest = { ...input, email, domain: domain ?? null, domainMatch, at };

  let [contact] = input.ref ? await d.select().from(contacts).where(eq(contacts.refCode, input.ref)).limit(1) : [];
  if (!contact) [contact] = await d.select().from(contacts).where(eq(contacts.email, email)).limit(1);
  let [company] = contact?.companyId ? await d.select().from(companies).where(eq(companies.id, contact.companyId)) : [];
  // Eerst het exacte domein. Daarna het maildomein (als dat erbij hoort) en het hoofddomein: app.acme.nl hoort bij acme.nl.
  const mailDomain = !FREE_MAIL.test(email) && (domainMatch || !input.domain) ? email.split("@")[1] : undefined;
  for (const candidate of [domain, mailDomain, ...parents(domain)]) {
    if (!company && candidate) [company] = await d.select().from(companies).where(sql`lower(regexp_replace(${companies.domain}, '^www\\.', '')) = ${candidate}`).limit(1);
  }
  const isNew = !company;
  if (!company) [company] = await d.insert(companies).values({ name: mailDomain ?? domain ?? input.name, domain: mailDomain ?? domain ?? null, labels: ["bron:website"] }).returning();
  if (!contact) {
    const [first, ...rest] = input.name.trim().split(/\s+/);
    [contact] = await d.insert(contacts).values({
      companyId: company.id, email, emailStatus: "verified", firstName: first || null, lastName: rest.join(" ") || null, title: input.role ?? null,
      refCode: newRefCode(), lawfulBasis: "zelf aangevraagd via blablabuild.com/vibe-check",
    }).onConflictDoNothing().returning();
  }
  // Vraagt dezelfde persoon later nog iets aan zonder klik-ID, dan blijft de eerdere advertentieklik staan. Nooit die van een collega.
  const previous = company.websiteRequest?.email === email ? company.websiteRequest.attribution : null;
  if (!fromGoogleAds(req.attribution) && fromGoogleAds(previous)) req.attribution = previous;
  const labels = fromGoogleAds(req.attribution) ? [...new Set([...company.labels, "bron:google-ads"])] : company.labels;
  // Een gesprek aanvragen mag een openstaande pre-scan (met toestemming) niet wissen; het gesprek staat wel in de tijdlijn en in de taken.
  // Ook een aanvraag van een onbevestigde afzender verdringt geen openstaande pre-scan van iemand die wel bij het domein hoort.
  const current = company.websiteRequest;
  const openPrescan = current?.kind === "prescan" && (isOpenRequest(company) || Boolean(company.vibeCheckRun));
  const keepPrescan = openPrescan && (input.kind === "call" || (Boolean(current?.domainMatch) && !domainMatch));
  await d.update(companies).set({ websiteRequest: keepPrescan ? company.websiteRequest : req, labels, updatedAt: sql`now()` }).where(eq(companies.id, company.id));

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
      [input.built && `Gebouwd met: ${human(input.built)}`, input.data && `Data: ${human(input.data)}`, input.stage && `Fase: ${human(input.stage)}`, input.risk && `Risico: ${human(input.risk)}`].filter(Boolean).join(" · ") || null,
    ].filter(Boolean).join("\n"),
  });
  await notifySlack("vibecheck", `${prescan ? ":mag:" : ":telephone_receiver:"} *${prescan ? "Pre-scan aangevraagd" : "Gesprek aangevraagd"}* via de website: ${slackSafe(input.name)} (${slackSafe(email)})${req.domain ? ` · ${slackSafe(req.domain)}` : ""}`, {
    Functie: input.role ? slackSafe(input.role) : null, Eigenaarschap: prescan ? (req.domainMatch ? "e-mail hoort bij domein" : "verifiëren") : null,
    Herkomst: slackSafe(attributionLabel(req.attribution) ?? "") || null, Risico: human(input.risk), Nieuw: isNew ? "ja, nog niet in het CRM" : "nee, stond er al in", Bericht: input.message ? slackSafe(input.message.slice(0, 300)) : null,
  }, crmUrl(`/companies/${company.id}`));
  return { companyId: company.id, contactId: contact?.id, isNew };
}
