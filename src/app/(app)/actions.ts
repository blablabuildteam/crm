"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { sourceTargetGroup } from "@/lib/services/sourcing";
import { enrollNextBatch } from "@/lib/services/enroll";
import { handleReply, recordEvent, advanceStage, findEnrollment } from "@/lib/services/events";
import { syncApollo } from "@/lib/services/sync";
import { runCompanyResearch, draftHook, approveHook } from "@/lib/services/research";
import { checkDraft, type DraftCheck } from "@/lib/ai";
import { lintDraft, type FormatKey, type LintResult } from "@/lib/playbook";
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE } from "@/lib/session";

async function currentUser() {
  return (await readSession((await cookies()).get(SESSION_COOKIE)?.value))?.u ?? "onbekend";
}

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
  const sendVia = str(f, "sendVia") ?? "gmail";
  const values = {
    campaignId, key: str(f, "key") ?? "A", name: str(f, "name") ?? "Variant",
    hypothesis: str(f, "hypothesis"), subject: str(f, "subject"), body: str(f, "body"),
    format: str(f, "format") ?? "custom", requiresHook: f.get("requiresHook") === "on",
    testedVariable: str(f, "testedVariable"), apolloSequenceId: str(f, "apolloSequenceId"), sendVia,
  };
  const [v] = await db().insert(schema.variants).values(values).onConflictDoUpdate({ target: [schema.variants.campaignId, schema.variants.key], set: values }).returning();
  // Stappen: stap 1 = onderwerp + body; stap 2/3 = opvolgingen (leeg = geen)
  const steps = [
    { stepNo: 1, delayDays: 0, subject: values.subject, body: values.body },
    { stepNo: 2, delayDays: Number(str(f, "delay2") ?? 3), subject: null, body: str(f, "body2") },
    { stepNo: 3, delayDays: Number(str(f, "delay3") ?? 4), subject: null, body: str(f, "body3") },
  ];
  for (const st of steps) {
    if (st.body) {
      await db().insert(schema.variantSteps).values({ variantId: v.id, ...st, body: st.body })
        .onConflictDoUpdate({ target: [schema.variantSteps.variantId, schema.variantSteps.stepNo], set: { delayDays: st.delayDays, subject: st.subject, body: st.body } });
    } else {
      await db().delete(schema.variantSteps).where(and(eq(schema.variantSteps.variantId, v.id), eq(schema.variantSteps.stepNo, st.stepNo)));
    }
  }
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
  revalidatePath(`/people/${contactId}`);
}

export async function addNote(f: FormData) {
  const contactId = str(f, "contactId")!;
  const text = str(f, "text");
  if (text) await recordEvent({ contactId, type: "note", source: "manual", payload: { text } });
  revalidatePath(`/people/${contactId}`);
}

export async function setStage(f: FormData) {
  const contactId = str(f, "contactId")!;
  const stage = str(f, "stage") as (typeof schema.stageEnum.enumValues)[number];
  await db().update(schema.contacts).set({ stage, updatedAt: sql`now()` }).where(eq(schema.contacts.id, contactId));
  await recordEvent({ contactId, type: "stage_change", source: "manual", payload: { stage } });
  if (stage === "vibe_check") await advanceStage(contactId, "vibe_check");
  revalidatePath(`/people/${contactId}`);
}

export async function addSuppression(f: FormData) {
  const v = str(f, "value");
  if (!v) return;
  await db().insert(schema.suppressions).values(v.includes("@") ? { email: v.toLowerCase(), reason: "manual" } : { domain: v.toLowerCase(), reason: "manual" });
  revalidatePath("/settings");
}

export async function saveCompanyFields(f: FormData) {
  const id = str(f, "companyId")!;
  await db().update(schema.companies).set({
    trigger: str(f, "trigger"), triggerType: str(f, "triggerType"), triggerUrl: str(f, "triggerUrl"),
    currentSolution: str(f, "currentSolution"), notes: str(f, "notes"), updatedAt: sql`now()`,
  }).where(eq(schema.companies.id, id));
  revalidatePath(`/companies/${id}`);
  revalidatePath("/research");
}

export async function researchCompanyAction(f: FormData) {
  const id = str(f, "companyId")!;
  await runCompanyResearch(id);
  revalidatePath(`/companies/${id}`);
  revalidatePath("/research");
}

export async function draftHookAction(f: FormData) {
  const id = str(f, "contactId")!;
  await draftHook(id, (str(f, "format") as FormatKey) ?? undefined);
  revalidatePath(`/people/${id}`);
  revalidatePath("/research");
}

export async function approveHookAction(f: FormData) {
  const id = str(f, "contactId")!;
  const hook = str(f, "hook");
  if (hook) await approveHook(id, hook, await currentUser());
  revalidatePath(`/people/${id}`);
  revalidatePath("/research");
}

export async function savePersonNotes(f: FormData) {
  const id = str(f, "contactId")!;
  await db().update(schema.contacts).set({ notes: str(f, "notes"), updatedAt: sql`now()` }).where(eq(schema.contacts.id, id));
  revalidatePath(`/people/${id}`);
}

export type CheckState = { lint?: LintResult; ai?: DraftCheck; error?: string; text?: string };
export async function checkDraftAction(_prev: CheckState, f: FormData): Promise<CheckState> {
  const text = str(f, "text") ?? "";
  const lint = lintDraft(text, { template: f.get("template") === "1" });
  if (f.get("deep") !== "1") return { lint, text };
  try {
    return { lint, ai: await checkDraft(text, { format: str(f, "format") ?? undefined }), text };
  } catch (e) {
    return { lint, text, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function updateMailbox(f: FormData) {
  const id = str(f, "mailboxId")!;
  await db().update(schema.mailboxes).set({
    fromName: str(f, "fromName"), signature: str(f, "signature"),
    dailyLimit: Math.max(1, Math.min(200, Number(str(f, "dailyLimit") ?? 30))), active: f.get("active") === "on",
  }).where(eq(schema.mailboxes.id, id));
  revalidatePath("/settings");
}

export async function runMailNow() {
  const { syncInbox, sendDue } = await import("@/lib/services/mail");
  await syncInbox();
  await sendDue();
  revalidatePath("/");
}
