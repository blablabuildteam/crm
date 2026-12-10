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
]);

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
  stage: stageEnum("stage").notNull().default("sourced"),
  ownerEmail: text("owner_email"),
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
  stage: stageEnum("stage").notNull().default("sourced"),
  /** Grondslag voor contact (AVG): bijv. "gerechtvaardigd belang B2B", "opt-in". */
  lawfulBasis: text("lawful_basis"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("contacts_apollo_person_id_uq").on(t.apolloPersonId),
  index("contacts_email_idx").on(t.email),
  index("contacts_company_idx").on(t.companyId),
]);

/** Doelgroep / segment, bijv. "SaaS 20-200 fte NL, founders". */
export const targetGroups = pgTable("target_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  /** De Apollo-zoekfilters waarmee deze groep gesourcet wordt (herhaalbaar). */
  apolloFilters: jsonb("apollo_filters").$type<Record<string, unknown>>(),
  /** Pijnpunten / invalshoek voor deze groep; gaat mee in de personalisatieprompt. */
  angle: text("angle"),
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
  dailyNewContactLimit: integer("daily_new_contact_limit").notNull().default(30),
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
  /** Instructie voor Claude om een persoonlijke openingszin te schrijven. */
  personalizationPrompt: text("personalization_prompt"),
  apolloSequenceId: text("apollo_sequence_id"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("variants_campaign_key_uq").on(t.campaignId, t.key)]);

export const enrollments = pgTable("enrollments", {
  id: uuid("id").primaryKey().defaultRandom(),
  contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  variantId: uuid("variant_id").notNull().references(() => variants.id),
  personalizedOpener: text("personalized_opener"),
  status: text("status").notNull().default("pending"), // pending | pushed | active | finished | stopped | failed
  error: text("error"),
  enrolledAt: timestamp("enrolled_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("enrollments_contact_campaign_uq").on(t.contactId, t.campaignId)]);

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
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Nooit (meer) mailen. Wordt gecontroleerd vóór elke inschrijving. */
export const suppressions = pgTable("suppressions", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email"),
  domain: text("domain"),
  reason: text("reason").notNull(), // unsubscribe | bounce | complaint | customer | manual
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("suppressions_email_idx").on(t.email), index("suppressions_domain_idx").on(t.domain)]);
