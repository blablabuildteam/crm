import { sql } from "drizzle-orm";
import { db, schema } from "@/db";

let tables: string[] | null = null;

/** Leegt elke tabel (behalve de migratieadministratie), zodat elke test vanaf nul begint. */
export async function resetDb() {
  if (!tables) {
    const r = await db().execute(sql`select tablename from pg_tables where schemaname = 'public'`);
    tables = (r.rows as { tablename: string }[]).map((x) => `"${x.tablename}"`);
  }
  if (tables.length) await db().execute(sql.raw(`truncate ${tables.join(", ")} restart identity cascade`));
}

const { companies, contacts, campaigns, variants, variantSteps, mailboxes, enrollments, targetGroups } = schema;
let n = 0;
const uid = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

export async function makeCompany(v: Partial<typeof companies.$inferInsert> = {}) {
  const id = uid();
  const [row] = await db().insert(companies).values({ name: `Bedrijf ${id}`, domain: `bedrijf-${id}.nl`, ...v }).returning();
  return row;
}

export async function makeContact(v: Partial<typeof contacts.$inferInsert> = {}) {
  const companyId = v.companyId ?? (await makeCompany()).id;
  const [co] = await db().select().from(companies).where(sql`${companies.id} = ${companyId}`);
  const id = uid();
  const [row] = await db().insert(contacts).values({
    companyId, firstName: "Sanne", lastName: `Test${id}`, title: "Founder", role: "founder",
    email: `sanne.${id}@${co?.domain ?? "example.nl"}`, emailStatus: "verified", ...v,
  }).returning();
  return row;
}

export async function makeMailbox(v: Partial<typeof mailboxes.$inferInsert> = {}) {
  const { encrypt } = await import("@/lib/crypto");
  const [row] = await db().insert(mailboxes).values({ email: `sales+${uid()}@crm.test`, owner: "tester", fromName: "Tester", refreshTokenEnc: encrypt("refresh-token"), ...v }).returning();
  return row;
}

export async function makeTargetGroup(v: Partial<typeof targetGroups.$inferInsert> = {}) {
  const [row] = await db().insert(targetGroups).values({ name: `Groep ${uid()}`, ...v }).returning();
  return row;
}

/** Campagne met één actieve variant en de gegeven stappen (standaard: 2 mails). */
export async function makeCampaign(opts: { steps?: Partial<typeof variantSteps.$inferInsert>[]; campaign?: Partial<typeof campaigns.$inferInsert>; variant?: Partial<typeof variants.$inferInsert> } = {}) {
  const [campaign] = await db().insert(campaigns).values({ name: `Campagne ${uid()}`, status: "active", ...opts.campaign }).returning();
  const [variant] = await db().insert(variants).values({ campaignId: campaign.id, key: "A", name: "Controle", subject: "vraag over {{company}}", requiresHook: false, ...opts.variant }).returning();
  const steps = opts.steps ?? [
    { stepNo: 1, delayDays: 0, channel: "email", subject: "vraag over {{company}}", body: "Hoi {{first_name}},\n\nKorte vraag over {{company}}. Mag ik je iets sturen?" },
    { stepNo: 2, delayDays: 3, channel: "email", body: "Hoi {{first_name}}, nog even hierover. Relevant?" },
  ];
  const rows = steps.length ? await db().insert(variantSteps).values(steps.map((s, i) => ({ variantId: variant.id, stepNo: i + 1, body: "", ...s }))).returning() : [];
  return { campaign, variant, steps: rows };
}

export async function makeEnrollment(v: Partial<typeof enrollments.$inferInsert> & { contactId: string; campaignId: string; variantId: string }) {
  const [row] = await db().insert(enrollments).values({ status: "active", nextStepNo: 1, nextSendAt: new Date(Date.now() - 60_000), ...v }).returning();
  return row;
}
