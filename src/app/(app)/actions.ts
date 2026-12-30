"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { sourceTargetGroup, parseList } from "@/lib/services/sourcing";
import { applyLearning, runLearningReport } from "@/lib/services/learn";
import { enrollNextBatch } from "@/lib/services/enroll";
import { handleReply, recordEvent, advanceStage, findEnrollment } from "@/lib/services/events";
import { syncApollo } from "@/lib/services/sync";
import { completeTask, materializeTasks, addFollowupTask } from "@/lib/services/tasks";
import { refreshSignals, recomputeCompany } from "@/lib/services/signals";
import { STARTER_VARIANTS } from "@/lib/starter";
import { startVibeCheck, SIGNED_STAGES } from "@/lib/services/vibecheck";
import { closeFreeScan, closeFreeScanTasks } from "@/lib/services/freescan";
import { handleMeetingBooked } from "@/lib/services/events";
import { amsterdamToIso } from "@/lib/schedule";
import { PRESETS } from "@/lib/presets";
import { DECISION_MAKER_FILTERS } from "@/lib/roles";
import { ANGLES, MAX_STEPS } from "@/lib/angles";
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

export async function createListGroup(f: FormData) {
  const list = parseList(str(f, "list") ?? "");
  if (!list.length) throw new Error("Plak minstens één bedrijf of domein");
  const name = str(f, "name") ?? "Eigen lijst";
  const label = (str(f, "label") ?? name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const [g] = await db().insert(schema.targetGroups).values({
    name, description: str(f, "description"), angle: str(f, "angle"), label, importList: list, apolloTotal: list.length,
    apolloFilters: { people: DECISION_MAKER_FILTERS },
  }).returning();
  redirect(`/target-groups/${g.id}`);
}

/** Regels toevoegen aan een bestaande lijst-doelgroep (dubbele worden overgeslagen). */
export async function appendToList(f: FormData) {
  const id = str(f, "targetGroupId")!;
  const [g] = await db().select().from(schema.targetGroups).where(eq(schema.targetGroups.id, id));
  const have = new Set((g?.importList ?? []).map((x) => x.q.toLowerCase()));
  const add = parseList(str(f, "list") ?? "").filter((x) => !have.has(x.q.toLowerCase()));
  const list = [...(g?.importList ?? []), ...add];
  await db().update(schema.targetGroups).set({ importList: list, apolloTotal: list.length }).where(eq(schema.targetGroups.id, id));
  revalidatePath(`/target-groups/${id}`);
}

export async function runSourcing(f: FormData) {
  const id = str(f, "targetGroupId")!;
  const pages = Math.min(10, Math.max(1, Number(str(f, "pages") ?? 1)));
  let q: string;
  try {
    const r = await sourceTargetGroup(id, { pages, reveal: str(f, "reveal") === "on" });
    q = `bedrijven=${r.companyCount}&contacten=${r.contactCount}&credits=${r.revealed}${r.timedOut ? "&deels=1" : ""}${r.excluded.length ? `&uitgesloten=${encodeURIComponent(r.excluded.slice(0, 10).join(", "))}&nuit=${r.excluded.length}` : ""}`;
  } catch (e) {
    console.error("[sourcing]", e);
    q = `sourcefout=${encodeURIComponent((e instanceof Error ? e.message : String(e)).slice(0, 400))}`;
  }
  revalidatePath(`/target-groups/${id}`);
  redirect(`/target-groups/${id}?${q}`);
}

/** Begint de doelgroep weer bij Apollo-pagina 1 (bv. na een maand: nieuwe bedrijven). Bestaande bedrijven blijven staan. */
export async function resetSourcing(f: FormData) {
  const id = str(f, "targetGroupId")!;
  await db().update(schema.targetGroups).set({ sourcedPages: 0 }).where(eq(schema.targetGroups.id, id));
  revalidatePath(`/target-groups/${id}`);
}

/** Doelgroep weg (bedrijven en contacten blijven in het CRM). Niet als er een campagne aan hangt. */
export async function deleteTargetGroup(f: FormData) {
  const id = str(f, "targetGroupId")!;
  const [c] = await db().select({ id: schema.campaigns.id }).from(schema.campaigns).where(eq(schema.campaigns.targetGroupId, id)).limit(1);
  if (c) redirect(`/target-groups/${id}?sourcefout=${encodeURIComponent("Er hangt een campagne aan deze doelgroep; verwijder of verplaats die eerst")}`);
  await db().delete(schema.targetGroups).where(eq(schema.targetGroups.id, id));
  revalidatePath("/target-groups");
  redirect("/target-groups");
}

export async function createCampaign(f: FormData) {
  const [c] = await db().insert(schema.campaigns).values({
    name: str(f, "name") ?? "Nieuwe campagne",
    targetGroupId: str(f, "targetGroupId"),
    dailyNewContactLimit: Number(str(f, "dailyNewContactLimit") ?? 25),
    mailboxId: str(f, "mailboxId") || null,
    linkedinTiers: f.getAll("linkedinTiers").map(String).filter((t) => ["A", "B", "C"].includes(t)),
  }).returning();
  if (f.get("starter") === "on") await addStarterVariants(c.id);
  redirect(`/campaigns/${c.id}`);
}

async function addStarterVariants(campaignId: string) {
  const d = db();
  for (const sv of STARTER_VARIANTS) {
    const firstMail = sv.steps.find((x) => x.channel === "email");
    const [v] = await d.insert(schema.variants).values({
      campaignId, key: sv.key, name: sv.name, hypothesis: sv.hypothesis, subject: sv.subject, body: firstMail?.body ?? null,
      format: sv.format, requiresHook: false, testedVariable: sv.testedVariable, sendVia: "gmail",
      angle: sv.angle, offer: sv.offer, tiers: sv.tiers, roles: sv.roles,
    }).onConflictDoNothing().returning();
    if (!v) continue;
    await d.insert(schema.variantSteps).values(sv.steps.map((st, i) => ({
      variantId: v.id, stepNo: i + 1, channel: st.channel, delayDays: st.delayDays, body: st.body, subject: st === firstMail ? sv.subject : null,
    })));
  }
}

export async function upsertVariant(f: FormData) {
  const campaignId = str(f, "campaignId")!;
  const sendVia = str(f, "sendVia") ?? "gmail";
  // Stappen 1..6: kanaal + werkdagen na vorige stap + tekst. "none" = stap weg; daarna schuiven de rest op.
  const steps: { channel: string; delayDays: number; body: string }[] = [];
  for (let n = 1; n <= MAX_STEPS; n++) {
    const channel = str(f, `ch${n}`) ?? "none";
    const body = str(f, `body${n}`) ?? "";
    if (channel === "none" || (!body && channel !== "linkedin_visit")) continue;
    steps.push({ channel, delayDays: steps.length === 0 ? 0 : Math.max(0, Number(str(f, `delay${n}`) ?? 3)), body });
  }
  const firstMail = steps.find((x) => x.channel === "email");
  const values = {
    campaignId, key: str(f, "key") ?? "A", name: str(f, "name") ?? "Variant",
    hypothesis: str(f, "hypothesis"), subject: str(f, "subject"), body: firstMail?.body ?? null,
    format: str(f, "format") ?? "custom", requiresHook: f.get("requiresHook") === "on",
    testedVariable: str(f, "testedVariable"), apolloSequenceId: str(f, "apolloSequenceId"), sendVia,
    angle: str(f, "angle"), offer: str(f, "offer"), tiers: f.getAll("tiers").map(String).filter(Boolean),
    roles: f.getAll("roles").map(String).filter(Boolean),
  };
  const d = db();
  const [v] = await d.insert(schema.variants).values(values).onConflictDoUpdate({ target: [schema.variants.campaignId, schema.variants.key], set: values }).returning();
  await d.delete(schema.variantSteps).where(and(eq(schema.variantSteps.variantId, v.id), sql`${schema.variantSteps.stepNo} > ${steps.length}`));
  for (const [i, st] of steps.entries()) {
    const row = { channel: st.channel, delayDays: st.delayDays, body: st.body, subject: st === firstMail ? values.subject : null };
    await d.insert(schema.variantSteps).values({ variantId: v.id, stepNo: i + 1, ...row })
      .onConflictDoUpdate({ target: [schema.variantSteps.variantId, schema.variantSteps.stepNo], set: row });
  }
  revalidatePath(`/campaigns/${campaignId}`);
}

export async function toggleVariant(f: FormData) {
  const id = str(f, "variantId")!;
  await db().update(schema.variants).set({ active: sql`not ${schema.variants.active}` }).where(eq(schema.variants.id, id));
  revalidatePath(`/campaigns/${str(f, "campaignId")}`);
}

export async function setCampaignMailbox(f: FormData) {
  const id = str(f, "campaignId")!;
  await db().update(schema.campaigns).set({
    mailboxId: str(f, "mailboxId") || null,
    linkedinTiers: f.getAll("linkedinTiers").map(String).filter((t) => ["A", "B", "C"].includes(t)),
    dailyNewContactLimit: Math.max(1, Math.min(200, Number(str(f, "dailyNewContactLimit") ?? 25))),
  }).where(eq(schema.campaigns.id, id));
  revalidatePath(`/campaigns/${id}`);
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
  const d = db();
  // Eerst vooruitzetten (persoon én bedrijf), daarna de persoon precies op de gekozen fase, ook als dat een stap terug is.
  // Verloren of niet mailen geldt voor deze persoon; het bedrijf sluit je op de bedrijfspagina.
  if (stage !== "lost" && stage !== "do_not_contact") await advanceStage(contactId, stage);
  await d.update(schema.contacts).set({ stage, updatedAt: sql`now()` }).where(eq(schema.contacts.id, contactId));
  await recordEvent({ contactId, type: "stage_change", source: "manual", payload: { stage, by: await currentUser() } });
  revalidatePath(`/people/${contactId}`);
}

/** Fase en waarde van een bedrijf (de deal). De mensen gaan mee vooruit, nooit terug. */
export async function setCompanyStage(f: FormData) {
  const companyId = str(f, "companyId")!;
  const stage = schema.stageEnum.enumValues.find((s) => s === str(f, "stage"));
  if (!stage) return;
  const value = Number((str(f, "dealValue") ?? "").replace(/[^0-9]/g, ""));
  const dealValue = value > 0 && value < 100_000_000 ? value : null;
  const d = db();
  const [co] = await d.select().from(schema.companies).where(eq(schema.companies.id, companyId));
  if (!co) return;
  await d.update(schema.companies).set({ stage, dealValue, updatedAt: sql`now()` }).where(eq(schema.companies.id, companyId));
  if (co.stage !== stage) {
    await d.insert(schema.events).values({ companyId, type: "stage_change", source: "manual", payload: { stage, from: co.stage, by: await currentUser() } });
    if (["proposal", "won", "lost", "do_not_contact"].includes(stage)) await closeFreeScanTasks(companyId);
    const email = co.websiteRequest?.email;
    if (email && ["positive", "vibe_check", "proposal", "won"].includes(stage)) {
      const [c] = await d.select({ id: schema.contacts.id }).from(schema.contacts).where(and(eq(schema.contacts.companyId, companyId), eq(schema.contacts.email, email))).limit(1);
      if (c) await advanceStage(c.id, stage);
    }
  }
  revalidatePath(`/companies/${companyId}`);
  revalidatePath("/vibe-checks");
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
    fromName: str(f, "fromName"), signature: str(f, "signature"), owner: str(f, "owner")?.toLowerCase() ?? null,
    dailyLimit: Math.max(1, Math.min(200, Number(str(f, "dailyLimit") ?? 60))), active: f.get("active") === "on",
  }).where(eq(schema.mailboxes.id, id));
  revalidatePath("/settings");
}

export async function runMailNow() {
  const { syncInbox, sendDue } = await import("@/lib/services/mail");
  await syncInbox();
  await materializeTasks();
  await sendDue();
  revalidatePath("/");
}

export async function completeTaskAction(f: FormData) {
  await completeTask(str(f, "taskId")!, str(f, "outcome") ?? "done");
  const back = str(f, "back");
  if (back?.startsWith("/companies/")) revalidatePath(back);
  revalidatePath("/today");
}

export async function addTaskAction(f: FormData) {
  const contactId = str(f, "contactId");
  await addFollowupTask({ contactId, companyId: str(f, "companyId"), title: str(f, "title") ?? "Opvolgen", body: str(f, "body") ?? undefined, dueAt: str(f, "dueAt") ? new Date(str(f, "dueAt")!) : undefined });
  revalidatePath("/today");
  if (contactId) revalidatePath(`/people/${contactId}`);
}

export async function setLinkedinStatus(f: FormData) {
  const contactId = str(f, "contactId")!;
  await db().update(schema.contacts).set({ linkedinStatus: str(f, "status") }).where(eq(schema.contacts.id, contactId));
  revalidatePath(`/people/${contactId}`);
}

/** DNS-mailcheck + labels + tier voor één bedrijf of een hele doelgroep. */
export async function refreshSignalsAction(f: FormData) {
  const companyId = str(f, "companyId");
  const groupId = str(f, "targetGroupId");
  const ids = companyId ? [companyId] : groupId
    ? (await db().select({ id: schema.targetGroupMembers.companyId }).from(schema.targetGroupMembers).where(eq(schema.targetGroupMembers.targetGroupId, groupId))).map((r) => r.id)
    : [];
  await refreshSignals(ids, { force: !!companyId });
  if (companyId) revalidatePath(`/companies/${companyId}`);
  if (groupId) revalidatePath(`/target-groups/${groupId}`);
}

export async function saveCompanySegment(f: FormData) {
  const id = str(f, "companyId")!;
  const tier = str(f, "tier");
  const labels = (str(f, "labels") ?? "").split(",").map((l) => l.trim().toLowerCase()).filter(Boolean);
  const own = labels.filter((l) => !["stack:", "mail:", "trigger:", "size:", "scan:", "funding:", "sector:", "securitytxt:"].some((p) => l.startsWith(p)));
  await db().update(schema.companies).set({ labels: own, tierManual: !!tier && tier !== "auto", ...(tier && tier !== "auto" ? { tier } : {}) }).where(eq(schema.companies.id, id));
  await recomputeCompany(id);
  revalidatePath(`/companies/${id}`);
}

export async function createTargetGroupFromPreset(f: FormData) {
  const p = PRESETS[str(f, "preset")!];
  if (!p) throw new Error("Onbekend recept");
  // Bestaat dit recept al als doelgroep? Dan daarheen, geen tweede (lege) groep.
  const [existing] = await db().select({ id: schema.targetGroups.id }).from(schema.targetGroups).where(eq(schema.targetGroups.label, p.label)).limit(1);
  if (existing) redirect(`/target-groups/${existing.id}`);
  const [g] = await db().insert(schema.targetGroups).values({
    name: p.name, description: p.why, label: p.label, angle: `${ANGLES[p.angle]?.name}: ${ANGLES[p.angle]?.pain}`, apolloFilters: p.filters(),
  }).returning();
  redirect(`/target-groups/${g.id}`);
}

export async function startVibeCheckAction(f: FormData) {
  const id = str(f, "companyId")!;
  let q: string;
  try {
    if (f.get("confirm") !== "on") throw new Error("Vink aan dat de klant getekend heeft en toestemming gaf.");
    const level = str(f, "level") === "2" ? 2 : 1;
    if (level === 2 && f.get("confirmActive") !== "on") throw new Error("Niveau 2 (actief) alleen als de klant daar expliciet voor tekende: vink dat aan.");
    await startVibeCheck(id, { level, agreementDate: str(f, "agreementDate") ?? "", agreementRef: str(f, "agreementRef"), startedBy: await currentUser() });
    q = "vc=gestart";
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath(`/companies/${id}`);
  redirect(`/companies/${id}?${q}#vibecheck`);
}

/** Gratis pre-scan starten op basis van de aanvraag (met toestemming) via de website. */
export async function startPrescanAction(f: FormData) {
  const id = str(f, "companyId")!;
  const back = str(f, "back") ?? `/companies/${id}`;
  let q: string;
  try {
    await startVibeCheck(id, { level: 1, agreementDate: "", startedBy: await currentUser(), prescan: { ownershipVerified: f.get("ownershipVerified") === "on" } });
    q = "vc=gestart";
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath(back);
  redirect(`${back}${back.includes("?") ? "&" : "?"}${q}`);
}

/** Vervolg op de uitslag van de gratis scan: gesprek vastleggen, voorstel gestuurd, of afgevallen. */
export async function freeScanStepAction(f: FormData) {
  const id = str(f, "companyId")!;
  const back = str(f, "back") ?? `/companies/${id}`;
  const step = str(f, "step");
  let q = "";
  try {
    if (step === "meeting") {
      const startsAt = amsterdamToIso(str(f, "startsAt") ?? "");
      if (!startsAt) throw new Error("Vul in wanneer het gesprek is.");
      const [co] = await db().select().from(schema.companies).where(eq(schema.companies.id, id));
      if (!co?.websiteRequest) throw new Error("Geen aanvraag gevonden bij dit bedrijf.");
      await handleMeetingBooked({ email: co.websiteRequest.email, startsAt, source: "manual", externalId: `freescan:${id}:${startsAt}`, payload: { by: await currentUser() } });
    } else if (step === "proposal" || step === "lost") {
      await closeFreeScan(id, step, await currentUser());
    }
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath(back);
  redirect(q ? `${back}?${q}` : back);
}

/** Nieuwe Vibe Check voor een klant die getekend heeft: bedrijf (en contact) aanmaken of vinden, fase Vibe check, scan starten. */
export async function newVibeCheckAction(f: FormData) {
  let q: string;
  try {
    if (f.get("confirm") !== "on") throw new Error("Vink aan dat de klant getekend heeft en toestemming gaf.");
    const level = str(f, "level") === "2" ? 2 : 1;
    if (level === 2 && f.get("confirmActive") !== "on") throw new Error("Niveau 2 (actief) alleen als de klant daar expliciet voor tekende: vink dat aan.");
    const domain = (str(f, "domain") ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new Error("Vul een geldig domein in, bv. acme.nl");
    const d = db();
    let [co] = await d.select().from(schema.companies).where(sql`lower(regexp_replace(${schema.companies.domain}, '^www\\.', '')) = ${domain}`).limit(1);
    if (!co) [co] = await d.insert(schema.companies).values({ name: str(f, "name") ?? domain, domain, labels: ["bron:handmatig"] }).returning();
    const email = str(f, "email")?.toLowerCase();
    if (email) {
      const [first, ...rest] = (str(f, "person") ?? "").split(/\s+/);
      await d.insert(schema.contacts).values({ companyId: co.id, email, emailStatus: "verified", firstName: first || null, lastName: rest.join(" ") || null, lawfulBasis: "klant (opdracht getekend)" }).onConflictDoNothing();
    }
    if (!SIGNED_STAGES.includes(co.stage)) await d.update(schema.companies).set({ stage: "vibe_check" }).where(eq(schema.companies.id, co.id));
    await startVibeCheck(co.id, { level, agreementDate: str(f, "agreementDate") ?? "", agreementRef: str(f, "agreementRef"), startedBy: await currentUser() });
    q = `vc=gestart&bedrijf=${co.id}`;
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath("/vibe-checks");
  redirect(`/vibe-checks?${q}`);
}

export async function applyLearningAction(f: FormData) {
  await applyLearning(str(f, "id")!, await currentUser());
  revalidatePath("/insights");
}

export async function dismissLearning(f: FormData) {
  await db().update(schema.learnings).set({ status: "dismissed", decidedBy: await currentUser(), decidedAt: sql`now()` }).where(eq(schema.learnings.id, str(f, "id")!));
  revalidatePath("/insights");
}

export async function runLearningNow() {
  let q = "leren=klaar";
  try {
    const r = await runLearningReport({ by: await currentUser() });
    if ("skipped" in r && r.skipped) q = `leren=${encodeURIComponent(r.skipped)}`;
  } catch (e) {
    q = `leren=${encodeURIComponent(`Mislukt: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))}`;
  }
  redirect(`/insights?${q}#leren`);
}
