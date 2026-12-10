"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { sourceTargetGroup } from "@/lib/services/sourcing";
import { enrollNextBatch } from "@/lib/services/enroll";
import { handleReply, recordEvent, advanceStage, findEnrollment } from "@/lib/services/events";
import { syncApollo } from "@/lib/services/sync";

const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() ? v.trim() : null; };

function parseJson(text: string | null) {
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new Error("Apollo-filters zijn geen geldige JSON"); }
}

export async function createTargetGroup(f: FormData) {
  const [g] = await db().insert(schema.targetGroups).values({
    name: str(f, "name") ?? "Naamloze doelgroep",
    description: str(f, "description"),
    angle: str(f, "angle"),
    apolloFilters: parseJson(str(f, "apolloFilters")),
  }).returning();
  redirect(`/target-groups/${g.id}`);
}

export async function runSourcing(f: FormData) {
  const id = str(f, "targetGroupId")!;
  await sourceTargetGroup(id, { pages: Number(str(f, "pages") ?? 1), reveal: str(f, "reveal") === "on" });
  revalidatePath(`/target-groups/${id}`);
}

export async function createCampaign(f: FormData) {
  const [c] = await db().insert(schema.campaigns).values({
    name: str(f, "name") ?? "Nieuwe campagne",
    targetGroupId: str(f, "targetGroupId"),
    dailyNewContactLimit: Number(str(f, "dailyNewContactLimit") ?? 30),
  }).returning();
  redirect(`/campaigns/${c.id}`);
}

export async function upsertVariant(f: FormData) {
  const campaignId = str(f, "campaignId")!;
  const values = {
    campaignId, key: str(f, "key") ?? "A", name: str(f, "name") ?? "Variant",
    hypothesis: str(f, "hypothesis"), subject: str(f, "subject"), body: str(f, "body"),
    personalizationPrompt: str(f, "personalizationPrompt"), apolloSequenceId: str(f, "apolloSequenceId"),
  };
  await db().insert(schema.variants).values(values).onConflictDoUpdate({ target: [schema.variants.campaignId, schema.variants.key], set: values });
  revalidatePath(`/campaigns/${campaignId}`);
}

export async function toggleVariant(f: FormData) {
  const id = str(f, "variantId")!;
  await db().update(schema.variants).set({ active: sql`not ${schema.variants.active}` }).where(eq(schema.variants.id, id));
  revalidatePath(`/campaigns/${str(f, "campaignId")}`);
}

export async function setCampaignStatus(f: FormData) {
  const id = str(f, "campaignId")!;
  await db().update(schema.campaigns).set({ status: str(f, "status")! }).where(eq(schema.campaigns.id, id));
  revalidatePath(`/campaigns/${id}`);
}

export async function enrollNow(f: FormData) {
  const id = str(f, "campaignId")!;
  await enrollNextBatch(id);
  revalidatePath(`/campaigns/${id}`);
}

export async function syncNow() {
  await syncApollo();
  revalidatePath("/");
}

/** Plak de reply-tekst uit je inbox: Claude classificeert en Slack krijgt bericht als het positief is. */
export async function classifyPastedReply(f: FormData) {
  const contactId = str(f, "contactId")!;
  const text = str(f, "text");
  if (text) await handleReply({ contactId, text, source: "manual", externalId: `manual:${Date.now()}`, enrollmentId: await findEnrollment(contactId) });
  revalidatePath(`/contacts/${contactId}`);
}

export async function addNote(f: FormData) {
  const contactId = str(f, "contactId")!;
  const text = str(f, "text");
  if (text) await recordEvent({ contactId, type: "note", source: "manual", payload: { text } });
  revalidatePath(`/contacts/${contactId}`);
}

export async function setStage(f: FormData) {
  const contactId = str(f, "contactId")!;
  const stage = str(f, "stage") as (typeof schema.stageEnum.enumValues)[number];
  await db().update(schema.contacts).set({ stage, updatedAt: sql`now()` }).where(eq(schema.contacts.id, contactId));
  await recordEvent({ contactId, type: "stage_change", source: "manual", payload: { stage } });
  if (stage === "vibe_check") await advanceStage(contactId, "vibe_check");
  revalidatePath(`/contacts/${contactId}`);
}

export async function addSuppression(f: FormData) {
  const v = str(f, "value");
  if (!v) return;
  await db().insert(schema.suppressions).values(v.includes("@") ? { email: v.toLowerCase(), reason: "manual" } : { domain: v.toLowerCase(), reason: "manual" });
  revalidatePath("/settings");
}
