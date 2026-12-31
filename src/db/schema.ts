import {
  pgTable, pgEnum, text, integer, timestamp, boolean, jsonb, uuid, uniqueIndex, index, real,
} from "drizzle-orm/pg-core";

export const stageEnum = pgEnum("stage", [
  "sourced",      // binnengehaald uit Apollo
  "contacted",    // eerste mail verstuurd
  "engaged",      // klik / reply
  "positive",     // positieve reply
  "vibe_check",   // vibe check ingepland
  "proposal",
  "won",
  "lost",
  "do_not_contact",
]);

export const eventTypeEnum = pgEnum("event_type", [
  "sent", "delivered", "opened", "clicked", "replied", "bounced",
  "unsubscribed", "spam_complaint", "positive_reply", "negative_reply",
  "ooo", "meeting_booked", "note", "stage_change",
  "linkedin_visit", "linkedin_request", "linkedin_connected", "linkedin_message", "linkedin_reply", "scan_completed",
  "vibe_check_started", "vibe_check_report", "website_request",
]);

/** security.txt (RFC 9116): waar meld je een lek? Eén publiek bestand, bedoeld om gelezen te worden. */
export type SecurityTxt = {
  status: "ok" | "verlopen" | "ontbreekt" | "ongeldig" | "onbekend";
  url: string | null; contact: string[]; expires: string | null; policy: string | null;
  encryption: string | null; hiring: string | null; languages: string | null; canonical: string | null;
  issues: string[]; finding: string | null; checkedAt: string;
};

/**
 * Advertentieklik waarmee de aanvrager binnenkwam. gclid/gbraid/wbraid zijn de klik-ID's van Google Ads.
 * adConsent = marketingtoestemming op de site; zonder die toestemming nooit terugsturen naar Google.
 */
export type Attribution = {
  gclid?: string | null; gbraid?: string | null; wbraid?: string | null;
  utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null;
  landingPage?: string | null; clickedAt?: string | null; adConsent: boolean;
};

/** Aanvraag via blablabuild.com/vibe-check: een gesprek, of een gratis pre-scan met toestemming (bewijs: tijd, IP, versie van de tekst). */
export type WebsiteRequest = {
  leadId: string; kind: "call" | "prescan"; at: string; name: string; email: string; role?: string | null; message?: string | null;
  domain?: string | null; domainMatch?: boolean | null; consentAt?: string | null; consentIp?: string | null; consentVersion?: string | null;
  built?: string | null; data?: string | null; stage?: string | null; risk?: string | null; ref?: string | null;
  ownershipVerifiedBy?: string | null;
  attribution?: Attribution | null;
  /** De scan die op deze toestemming is gestart: één toestemming = één gratis scan. */
  usedRunId?: string | null;
};

export type MailCheck = {
  provider: "google" | "microsoft" | "other" | "none";
  spf: string | null; dmarc: string | null; dmarcPolicy: string | null;
  issues: string[]; verdict: "ok" | "zwak" | "spoofbaar" | "onbekend";
  /** Zin voor {{mail_finding}}, alleen als er iets mis is. */
  finding: string | null; checkedAt: string;
};

/** Uitkomst van een scan uit Securitycheck (de interne scanner met de scankit-MCP): de gratis scan of de betaalde Vibe Check. */
export type VibeCheck = {
  /** Ontbreekt bij rapporten van vóór dit onderscheid. */
  kind?: "prescan" | "full";
  runId: string; level: number | null; grade: string | null; headline: string | null;
  counts: Partial<Record<"critical" | "high" | "medium" | "low" | "info", number>>;
  reportUrl: string | null; finishedAt: string;
};

/** Een Vibe Check-scan die vanuit het CRM is gestart en nog loopt. De toestemming gaat mee naar Securitycheck. */
export type VibeCheckRun = {
  kind?: "prescan" | "full";
  runId: string; domain: string; level: 1 | 2; startedAt: string; startedBy: string;
  agreementDate: string; agreementRef: string | null; scanUrl: string | null;
};

export type ScanResult = {
  score?: number | string | null; grade?: string | null; summary?: string | null; reportUrl?: string | null; url?: string | null;
  findings?: { severity?: string; title: string }[]; raw?: Record<string, unknown>;
};

export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  apolloOrgId: text("apollo_org_id"),
  name: text("name").notNull(),
  domain: text("domain"),
  industry: text("industry"),
  employeeCount: integer("employee_count"),
  country: text("country"),
  city: text("city"),
  linkedinUrl: text("linkedin_url"),
  /** Vrije context voor personalisatie (bijv. recente nieuws, vacatures, tech stack). */
  enrichment: jsonb("enrichment").$type<Record<string, unknown>>(),
  /** "They have options": wat gebruiken ze nu? (concurrent, spreadsheet, intern team...) */
  currentSolution: text("current_solution"),
  /** Concrete, geverifieerde aanleiding om nu te mailen (vacature, review, launch, groei...). */
  trigger: text("trigger"),
  triggerType: text("trigger_type"), // hiring | review | launch | funding | growth | website | other
  triggerUrl: text("trigger_url"),
  /** Claude-research: alleen feiten uit de bron + suggesties, nooit mailtekst. */
  aiResearch: jsonb("ai_research").$type<Record<string, unknown>>(),
  notes: text("notes"),
  stage: stageEnum("stage").notNull().default("sourced"),
  /** Waarde van het voorstel of de opdracht, in hele euro's excl. btw. */
  dealValue: integer("deal_value"),
  ownerEmail: text("owner_email"),
  /** A = maatwerk (pre-scan na ja), B = zelfscan aanbieden, C = licht (LinkedIn). Automatisch tenzij tierManual. */
  tier: text("tier"),
  tierManual: boolean("tier_manual").notNull().default(false),
  tierReasons: jsonb("tier_reasons").$type<string[]>(),
  /** Labels: automatische (stack:, mail:, trigger:, size:, scan:, bron:) en eigen labels. */
  labels: text("labels").array().notNull().default([]),
  /** Publieke DNS-check (SPF/DMARC/MX). Geen request naar de website zelf. */
  mailCheck: jsonb("mail_check").$type<MailCheck>(),
  securityTxt: jsonb("security_txt").$type<SecurityTxt>(),
  websiteRequest: jsonb("website_request").$type<WebsiteRequest>(),
  /** Uitkomst van de zelfscan (via MCP-webhook). */
  scan: jsonb("scan").$type<ScanResult>(),
  scanAt: timestamp("scan_at", { withTimezone: true }),
  /** Laatste betaalde Vibe Check (Securitycheck), los van de gratis zelfscan hierboven. */
  vibeCheck: jsonb("vibe_check").$type<VibeCheck>(),
  vibeCheckAt: timestamp("vibe_check_at", { withTimezone: true }),
  /** Loopt er nu een scan (gestart vanuit het CRM)? Leeg zodra het rapport of een fout binnenkomt. */
  vibeCheckRun: jsonb("vibe_check_run").$type<VibeCheckRun>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("companies_apollo_org_id_uq").on(t.apolloOrgId),
  index("companies_domain_idx").on(t.domain),
]);

export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
  apolloPersonId: text("apollo_person_id"),
  apolloContactId: text("apollo_contact_id"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  title: text("title"),
  seniority: text("seniority"),
  email: text("email"),
  emailStatus: text("email_status"), // verified / guessed / unavailable (Apollo)
  linkedinUrl: text("linkedin_url"),
  city: text("city"),
  country: text("country"),
  phone: text("phone"),
  /** Overige Apollo-velden (departments, headline, employment history...). */
  apolloData: jsonb("apollo_data").$type<Record<string, unknown>>(),
  /**
   * De persoonlijke openingszin, door een MENS geschreven (naam/project/plek, echt en specifiek).
   * Gaat als {{vibe_hook}} naar Apollo. Zonder hook geen inschrijving in varianten die er één vereisen.
   */
  hook: text("hook"),
  /** AI-concept (volgens de playbook-regels), wacht op goedkeuring door een mens. */
  hookDraft: jsonb("hook_draft").$type<{ hook: string; email: string; format: string; facts_used: string[]; issues: string[]; at: string }>(),
  hookBy: text("hook_by"),
  hookAt: timestamp("hook_at", { withTimezone: true }),
  notes: text("notes"),
  stage: stageEnum("stage").notNull().default("sourced"),
  /** Grondslag voor contact (AVG): bijv. "gerechtvaardigd belang B2B", "opt-in". */
  lawfulBasis: text("lawful_basis"),
  /** Persoonlijke code voor de zelfscan-link (?ref=), zodat een scan aan dit contact gekoppeld wordt. */
  refCode: text("ref_code"),
  /** none | visited | requested | connected | messaged | replied */
  linkedinStatus: text("linkedin_status"),
  /** founder | tech | founder_tech | other (uit de functietitel) */
  role: text("role"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("contacts_apollo_person_id_uq").on(t.apolloPersonId),
  uniqueIndex("contacts_ref_code_uq").on(t.refCode),
  index("contacts_email_idx").on(t.email),
  index("contacts_company_idx").on(t.companyId),
]);

/** Doelgroep / segment, bijv. "SaaS 20-200 fte NL, founders". */
/** Eén regel uit een geïmporteerde lijst: bedrijf of domein, met het haakje waarom we ze benaderen. */
export type ListItem = {
  q: string; hook?: string; url?: string;
  /** review: Apollo vond alleen een bedrijf met een andere naam; pas na "klopt" halen we het binnen (kost credits). */
  status: "open" | "found" | "not_found" | "excluded" | "review";
  companyId?: string; matched?: string; matchedDomain?: string; exact?: boolean; confirmed?: boolean;
};

export const targetGroups = pgTable("target_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  /** De Apollo-zoekfilters waarmee deze groep gesourcet wordt (herhaalbaar). */
  apolloFilters: jsonb("apollo_filters").$type<Record<string, unknown>>(),
  /** Pijnpunten / invalshoek voor deze groep; gaat mee in de personalisatieprompt. */
  angle: text("angle"),
  /** Elk bedrijf uit deze groep krijgt het label groep:<label> (zie presets). */
  label: text("label"),
  /** Aantal bedrijven dat Apollo voor deze filters vindt (bijgewerkt bij elke sourcing-run). */
  apolloTotal: integer("apollo_total"),
  /** Laatste Apollo-pagina die binnen is; de volgende run gaat verder bij +1. */
  /** null = groep van vóór het bijhouden (positie wordt geschat); 0 = vanaf het begin. */
  sourcedPages: integer("sourced_pages").default(0),
  /** Doelgroep uit een eigen lijst (bv. gasten van een podcast) i.p.v. Apollo-filters. */
  importList: jsonb("import_list").$type<ListItem[]>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const targetGroupMembers = pgTable("target_group_members", {
  targetGroupId: uuid("target_group_id").notNull().references(() => targetGroups.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("tgm_uq").on(t.targetGroupId, t.companyId)]);

export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  targetGroupId: uuid("target_group_id").references(() => targetGroups.id),
  status: text("status").notNull().default("draft"), // draft | active | paused | done
  /** Max. nieuwe contacten per dag (bescherming van de afzenderreputatie). */
  dailyNewContactLimit: integer("daily_new_contact_limit").notNull().default(25),
  /** Vanaf welke mailbox deze campagne mailt. Leeg = verdelen over alle actieve mailboxen. */
  mailboxId: uuid("mailbox_id"),
  /** LinkedIn-stappen alleen voor bedrijven in deze tiers (leeg = alle). Andere leads krijgen alleen de mails. */
  linkedinTiers: text("linkedin_tiers").array().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Variant = één te testen boodschap. Elke variant hoort bij een eigen Apollo-sequence
 * (zelfde stappen, andere copy) zodat Apollo de verzending + tracking per variant doet.
 */
export const variants = pgTable("variants", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  key: text("key").notNull(), // "A", "B", ...
  name: text("name").notNull(),
  hypothesis: text("hypothesis"),
  subject: text("subject"),
  body: text("body"),
  /** nine_word | bad_review | job_post | teardown | custom (zie /playbook) */
  format: text("format").notNull().default("custom"),
  /** Alleen contacten met een door een mens geschreven hook inschrijven. */
  requiresHook: boolean("requires_hook").notNull().default(true),
  /** Wat er in deze variant anders is dan in de controle (test één ding tegelijk). */
  testedVariable: text("tested_variable"),
  apolloSequenceId: text("apollo_sequence_id"),
  /** gmail = CRM verstuurt zelf via de gekoppelde mailbox; apollo = via een Apollo-sequence. */
  sendVia: text("send_via").notNull().default("gmail"),
  /** Welke pijn spreken we aan (zie playbook: angles). */
  angle: text("angle"),
  /** Wat bieden we aan: zelfscan | prescan | gesprek | partner | fix */
  offer: text("offer"),
  /** Alleen voor bedrijven in deze tiers (leeg = alle). */
  tiers: text("tiers").array().notNull().default([]),
  /** Voor welke rol: founder (zakelijk) en/of tech (CTO). Leeg = iedereen. founder_tech telt voor allebei. */
  roles: text("roles").array().notNull().default([]),
  active: boolean("active").notNull().default(true),
  /** Wanneer deze variant (weer) aanging: vangrails tellen alleen afmeldingen daarna. */
  activatedAt: timestamp("activated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("variants_campaign_key_uq").on(t.campaignId, t.key)]);

export const enrollments = pgTable("enrollments", {
  id: uuid("id").primaryKey().defaultRandom(),
  contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  variantId: uuid("variant_id").notNull().references(() => variants.id),
  /** Snapshot van de hook zoals die naar Apollo ging. */
  hookSnapshot: text("hook_snapshot"),
  status: text("status").notNull().default("pending"), // pending | pushed | active | replied | finished | stopped | failed
  error: text("error"),
  mailboxId: uuid("mailbox_id"),
  /** Volgende te versturen stap (gmail) en wanneer. */
  nextStepNo: integer("next_step_no"),
  nextSendAt: timestamp("next_send_at", { withTimezone: true }),
  gmailThreadId: text("gmail_thread_id"),
  lastRfcMessageId: text("last_rfc_message_id"),
  subject: text("subject"),
  /** Mislukte verzendpogingen voor de huidige stap (na 3 → failed). */
  attempts: integer("attempts").notNull().default(0),
  /** Gezet zodra een mail "geclaimd" is om te versturen (status sending); blijft staan als het afronden misging. */
  sendingAt: timestamp("sending_at", { withTimezone: true }),
  enrolledAt: timestamp("enrolled_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("enrollments_contact_campaign_uq").on(t.contactId, t.campaignId), index("enrollments_next_send_idx").on(t.nextSendAt)]);

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
  enrollmentId: uuid("enrollment_id").references(() => enrollments.id, { onDelete: "set null" }),
  type: eventTypeEnum("type").notNull(),
  source: text("source").notNull(), // apollo | webhook | manual | ai
  /** Unieke sleutel uit de bron, voorkomt dubbele events bij herhaald synchroniseren. */
  externalId: text("external_id"),
  payload: jsonb("payload").$type<Record<string, unknown>>(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("events_source_external_uq").on(t.source, t.externalId),
  index("events_contact_idx").on(t.contactId),
  index("events_type_idx").on(t.type),
]);

export const replyClassifications = pgTable("reply_classifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  label: text("label").notNull(), // positive | interested_later | not_interested | ooo | unsubscribe | wrong_person | other
  confidence: real("confidence"),
  summary: text("summary"),
  suggestedNextStep: text("suggested_next_step"),
  /** Waarom niet / waarom later: voor de bezwarenkaart op /insights. */
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Voorstel uit het leerrapport (Claude of een vangrail). Een mens keurt goed; niets gaat vanzelf live behalve een pauze bij te veel bounces/afmeldingen. */
export type LearningAction =
  | { type: "new_variant"; campaignId: string; basedOnVariantId?: string; testedVariable: string; hypothesis: string; name: string; subject: string; body: string }
  | { type: "pause_variant"; variantId: string }
  | { type: "note" };
export const learnings = pgTable("learnings", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull(), // insight | proposal | guardrail
  title: text("title").notNull(),
  detail: text("detail"),
  evidence: text("evidence"),
  action: jsonb("action").$type<LearningAction>(),
  status: text("status").notNull().default("open"), // open | applied | dismissed
  decidedBy: text("decided_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (t) => [index("learnings_status_idx").on(t.status, t.createdAt)]);

/** Nooit (meer) mailen. Wordt gecontroleerd vóór elke inschrijving. */
export const suppressions = pgTable("suppressions", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email"),
  domain: text("domain"),
  reason: text("reason").notNull(), // unsubscribe | bounce | complaint | customer | manual
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("suppressions_email_idx").on(t.email), index("suppressions_domain_idx").on(t.domain)]);

/** Gekoppelde Gmail-adressen waar het CRM zelf vanuit verstuurt. */
export const mailboxes = pgTable("mailboxes", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  fromName: text("from_name"),
  /** CRM-gebruiker van deze mailbox (loginnaam): krijgt de LinkedIn-taken van mensen die vanuit dit adres gemaild worden. */
  owner: text("owner"),
  /** Versleuteld (AES-GCM) met AUTH_SECRET. */
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  signature: text("signature"),
  dailyLimit: integer("daily_limit").notNull().default(60),
  active: boolean("active").notNull().default(true),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  /** Laatste fout bij lezen of versturen (bv. token ingetrokken). Leeg = alles in orde. */
  lastError: text("last_error"),
  lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
  /** Wanneer deze mailbox (weer) aanging: vangrails tellen alleen bounces daarna. */
  activatedAt: timestamp("activated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("mailboxes_email_uq").on(t.email)]);

/** Stappen van een variant wanneer het CRM zelf verstuurt (stap 1 + opvolgingen in hetzelfde gesprek). */
export const variantSteps = pgTable("variant_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  variantId: uuid("variant_id").notNull().references(() => variants.id, { onDelete: "cascade" }),
  stepNo: integer("step_no").notNull(),
  /** Werkdagen na de vorige stap. */
  delayDays: integer("delay_days").notNull().default(3),
  /** email | linkedin_visit | linkedin_connect | linkedin_dm | call */
  channel: text("channel").notNull().default("email"),
  /** Alleen de eerste mail heeft een onderwerp; volgende mails gaan als reply in hetzelfde gesprek. */
  subject: text("subject"),
  body: text("body").notNull().default(""),
}, (t) => [uniqueIndex("variant_steps_uq").on(t.variantId, t.stepNo)]);

/** Handmatige acties (LinkedIn, bellen, opvolgen na zelfscan) op de pagina Vandaag. */
export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
  enrollmentId: uuid("enrollment_id").references(() => enrollments.id, { onDelete: "cascade" }),
  stepNo: integer("step_no"),
  /** linkedin_visit | linkedin_connect | linkedin_dm | call | followup */
  kind: text("kind").notNull(),
  title: text("title"),
  body: text("body"),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
  status: text("status").notNull().default("open"), // open | done | skipped | cancelled
  outcome: text("outcome"),
  doneAt: timestamp("done_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("tasks_enrollment_step_uq").on(t.enrollmentId, t.stepNo), index("tasks_open_idx").on(t.status, t.dueAt)]);

/** Elke verstuurde en ontvangen mail in een gesprek. */
export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
  enrollmentId: uuid("enrollment_id").references(() => enrollments.id, { onDelete: "set null" }),
  mailboxId: uuid("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
  direction: text("direction").notNull(), // out | in
  stepNo: integer("step_no"),
  gmailMessageId: text("gmail_message_id"),
  gmailThreadId: text("gmail_thread_id"),
  rfcMessageId: text("rfc_message_id"),
  fromEmail: text("from_email"),
  toEmail: text("to_email"),
  subject: text("subject"),
  body: text("body"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("messages_gmail_id_uq").on(t.gmailMessageId),
  index("messages_thread_idx").on(t.gmailThreadId),
  index("messages_contact_idx").on(t.contactId),
]);

/** Inlogpogingen, voor de rem op raden (per IP en per gebruikersnaam). Oude regels ruimt de login zelf op. */
export const loginAttempts = pgTable("login_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  ip: text("ip"),
  username: text("username"),
  ok: boolean("ok").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("login_attempts_ip_idx").on(t.ip, t.at), index("login_attempts_user_idx").on(t.username, t.at)]);

/** Korte vergrendelingen (bv. één mail-cron tegelijk). Werkt ook met Neon HTTP, waar sessie-locks niet bestaan. */
export const locks = pgTable("locks", {
  name: text("name").primaryKey(),
  until: timestamp("until", { withTimezone: true }).notNull(),
});

/** Inkomende Gmail-berichten die we al bekeken en bewust genegeerd hebben (geen prospect). Alleen het id, geen inhoud. */
export const seenMessages = pgTable("seen_messages", {
  gmailMessageId: text("gmail_message_id").primaryKey(),
  mailboxId: uuid("mailbox_id"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});
