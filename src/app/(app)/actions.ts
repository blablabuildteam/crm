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
import { completeTask, addFollowupTask } from "@/lib/services/tasks";
import { refreshSignals, recomputeCompany } from "@/lib/services/signals";
import { STARTER_VARIANTS } from "@/lib/starter";
import { startVibeCheck, clearVibeCheckRun, SIGNED_STAGES } from "@/lib/services/vibecheck";
import { closeFreeScan, closeFreeScanTasks } from "@/lib/services/freescan";
import { handleMeetingBooked } from "@/lib/services/events";
import { amsterdamToIso } from "@/lib/schedule";
import { PRESETS } from "@/lib/presets";
import { DECISION_MAKER_FILTERS } from "@/lib/roles";
import { ANGLES, MAX_STEPS } from "@/lib/angles";
import { runCompanyResearch, draftHook, approveHook } from "@/lib/services/research";
import { checkDraft, type DraftCheck } from "@/lib/ai";
import { lintDraft, type FormatKey, type LintResult } from "@/lib/playbook";
import { requireUser } from "@/lib/auth";
import { safeNext } from "@/lib/session";
import { normDomain, normEmail } from "@/lib/domain";
import { stopCompany, stopSequence } from "@/lib/services/stop";

/** Terug naar een interne pagina met extra query, en een eventuele #anker netjes achteraan. Nooit naar buiten. */
function backWith(back: string | null | undefined, fallback: string, q: string) {
  const safe = back && safeNext(back) !== "/" ? safeNext(back) : fallback;
  if (!q) return safe;
  const [path, hash] = safe.split("#");
  return `${path}${path.includes("?") ? "&" : "?"}${q}${hash ? `#${hash}` : ""}`;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Let op: elke geëxporteerde functie hier is een publiek POST-endpoint. Begin ALTIJD met `await requireUser()`
// (tests/integration/actions-auth.test.ts controleert dat).

const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() ? v.trim() : null; };
const validDate = (v: string | null) => { const d = v ? new Date(v) : null; return d && !isNaN(d.getTime()) ? d : undefined; };
/** Geheel getal binnen grenzen; leeg of onzin → standaardwaarde. */
const int = (v: string | null, fallback: number, min: number, max: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== null ? Math.max(min, Math.min(max, n)) : fallback; };

function parseJson(text: string | null) {
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new Error("Apollo-filters zijn geen geldige JSON"); }
}

export async function createTargetGroup(f: FormData) {
  await requireUser();
  const [g] = await db().insert(schema.targetGroups).values({
    name: str(f, "name") ?? "Naamloze doelgroep",
    description: str(f, "description"),
    angle: str(f, "angle"),
    apolloFilters: parseJson(str(f, "apolloFilters")),
  }).returning();
  redirect(`/target-groups/${g.id}`);
}

export async function createListGroup(f: FormData) {
  await requireUser();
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
  await requireUser();
  const id = str(f, "targetGroupId")!;
  const [g] = await db().select().from(schema.targetGroups).where(eq(schema.targetGroups.id, id));
  const have = new Set((g?.importList ?? []).map((x) => x.q.toLowerCase()));
  const add = parseList(str(f, "list") ?? "").filter((x) => !have.has(x.q.toLowerCase()));
  const list = [...(g?.importList ?? []), ...add];
  await db().update(schema.targetGroups).set({ importList: list, apolloTotal: list.length }).where(eq(schema.targetGroups.id, id));
  revalidatePath(`/target-groups/${id}`);
}

/** Lijstregel waar Apollo alleen een gelijkende naam vond: "klopt" haalt hem bij de volgende run binnen, "verkeerd" niet. */
export async function reviewListItem(f: FormData) {
  await requireUser();
  const id = str(f, "targetGroupId")!;
  const i = int(str(f, "index"), -1, -1, 100_000);
  const ok = str(f, "ok") === "1";
  const [g] = await db().select().from(schema.targetGroups).where(eq(schema.targetGroups.id, id));
  const list = [...(g?.importList ?? [])];
  if (!list[i] || list[i].status !== "review") return;
  list[i] = ok ? { ...list[i], status: "open", confirmed: true } : { ...list[i], status: "not_found" };
  await db().update(schema.targetGroups).set({ importList: list }).where(eq(schema.targetGroups.id, id));
  revalidatePath(`/target-groups/${id}`);
}

export async function runSourcing(f: FormData) {
  await requireUser();
  const id = str(f, "targetGroupId")!;
  const pages = int(str(f, "pages"), 1, 1, 10);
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
  await requireUser();
  const id = str(f, "targetGroupId")!;
  await db().update(schema.targetGroups).set({ sourcedPages: 0 }).where(eq(schema.targetGroups.id, id));
  revalidatePath(`/target-groups/${id}`);
}

/** Doelgroep weg (bedrijven en contacten blijven in het CRM). Niet als er een campagne aan hangt. */
export async function deleteTargetGroup(f: FormData) {
  await requireUser();
  const id = str(f, "targetGroupId")!;
  const [c] = await db().select({ id: schema.campaigns.id }).from(schema.campaigns).where(eq(schema.campaigns.targetGroupId, id)).limit(1);
  if (c) redirect(`/target-groups/${id}?sourcefout=${encodeURIComponent("Er hangt een campagne aan deze doelgroep; verwijder of verplaats die eerst")}`);
  await db().delete(schema.targetGroups).where(eq(schema.targetGroups.id, id));
  revalidatePath("/target-groups");
  redirect("/target-groups");
}

export async function createCampaign(f: FormData) {
  await requireUser();
  const [c] = await db().insert(schema.campaigns).values({
    name: str(f, "name") ?? "Nieuwe campagne",
    targetGroupId: str(f, "targetGroupId"),
    dailyNewContactLimit: int(str(f, "dailyNewContactLimit"), 25, 1, 200),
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
  await requireUser();
  const campaignId = str(f, "campaignId")!;
  const sendVia = str(f, "sendVia") ?? "gmail";
  // Stappen 1..6: kanaal + werkdagen na vorige stap + tekst. "none" = stap weg; daarna schuiven de rest op.
  const steps: { channel: string; delayDays: number; body: string }[] = [];
  for (let n = 1; n <= MAX_STEPS; n++) {
    const channel = str(f, `ch${n}`) ?? "none";
    const body = str(f, `body${n}`) ?? "";
    if (channel === "none" || (!body && channel !== "linkedin_visit")) continue;
    steps.push({ channel, delayDays: steps.length === 0 ? 0 : int(str(f, `delay${n}`), 3, 0, 60), body });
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
  await requireUser();
  const id = str(f, "variantId")!;
  // Weer aanzetten = nieuwe meetperiode voor de vangrails (oude afmeldingen tellen niet opnieuw mee).
  await db().update(schema.variants).set({ active: sql`not ${schema.variants.active}`, activatedAt: sql`case when ${schema.variants.active} then ${schema.variants.activatedAt} else now() end` }).where(eq(schema.variants.id, id));
  revalidatePath(`/campaigns/${str(f, "campaignId")}`);
}

export async function setCampaignMailbox(f: FormData) {
  await requireUser();
  const id = str(f, "campaignId")!;
  await db().update(schema.campaigns).set({
    mailboxId: str(f, "mailboxId") || null,
    linkedinTiers: f.getAll("linkedinTiers").map(String).filter((t) => ["A", "B", "C"].includes(t)),
    dailyNewContactLimit: int(str(f, "dailyNewContactLimit"), 25, 1, 200),
  }).where(eq(schema.campaigns.id, id));
  revalidatePath(`/campaigns/${id}`);
}

export async function setCampaignStatus(f: FormData) {
  await requireUser();
  const id = str(f, "campaignId")!;
  const status = str(f, "status");
  if (!status || !["draft", "active", "paused", "done"].includes(status)) return;
  await db().update(schema.campaigns).set({ status }).where(eq(schema.campaigns.id, id));
  revalidatePath(`/campaigns/${id}`);
}

export async function enrollNow(f: FormData) {
  await requireUser();
  const id = str(f, "campaignId")!;
  let q: string;
  try {
    const r = await enrollNextBatch(id);
    q = "skipped" in r && r.skipped ? `ingeschreven=0&reden=${encodeURIComponent(r.skipped)}`
      : `ingeschreven=${r.enrolled}${"failures" in r && r.failures?.length ? `&reden=${encodeURIComponent(`${r.failures.length} mislukt: ${r.failures[0]}`)}` : ""}`;
  } catch (e) {
    q = `ingeschreven=0&reden=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  redirect(`/campaigns/${id}?${q}`);
}

export async function syncNow() {
  await requireUser();
  const r = await syncApollo().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  redirect(`/?sync=${"error" in r ? "fout" : "ok"}`);
}

/** Plak de reply-tekst uit je inbox: Claude classificeert en Slack krijgt bericht als het positief is. */
export async function classifyPastedReply(f: FormData) {
  await requireUser();
  const contactId = str(f, "contactId")!;
  const text = str(f, "text");
  if (text) await handleReply({ contactId, text, source: "manual", externalId: `manual:${Date.now()}`, enrollmentId: await findEnrollment(contactId) });
  revalidatePath(`/people/${contactId}`);
}

export async function addNote(f: FormData) {
  await requireUser();
  const contactId = str(f, "contactId")!;
  const text = str(f, "text");
  if (text) await recordEvent({ contactId, type: "note", source: "manual", payload: { text } });
  revalidatePath(`/people/${contactId}`);
}

export async function setStage(f: FormData) {
  const user = await requireUser();
  const contactId = str(f, "contactId")!;
  const stage = str(f, "stage") as (typeof schema.stageEnum.enumValues)[number];
  if (!schema.stageEnum.enumValues.includes(stage)) return;
  const d = db();
  // Handmatig verder in de funnel (gesprek, klant, afgemeld): koude reeksen bij dit bedrijf stoppen.
  if (!["sourced", "contacted", "engaged"].includes(stage)) await stopCompany(contactId, stage === "do_not_contact" || stage === "lost" ? "stopped" : "replied");
  // Eerst vooruitzetten (persoon én bedrijf), daarna de persoon precies op de gekozen fase, ook als dat een stap terug is.
  // Verloren of niet mailen geldt voor deze persoon; het bedrijf sluit je op de bedrijfspagina.
  if (stage !== "lost" && stage !== "do_not_contact") await advanceStage(contactId, stage);
  await d.update(schema.contacts).set({ stage, updatedAt: sql`now()` }).where(eq(schema.contacts.id, contactId));
  await recordEvent({ contactId, type: "stage_change", source: "manual", payload: { stage, by: user } });
  revalidatePath(`/people/${contactId}`);
}

/** Fase en waarde van een bedrijf (de deal). De mensen gaan mee vooruit, nooit terug. */
export async function setCompanyStage(f: FormData) {
  const user = await requireUser();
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
    await d.insert(schema.events).values({ companyId, type: "stage_change", source: "manual", payload: { stage, from: co.stage, by: user } });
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
  await requireUser();
  const v = str(f, "value");
  const reason = str(f, "reason") ?? "manual";
  const email = v?.includes("@") && !v.includes("/") ? normEmail(v) : null;
  const domain = email ? null : normDomain(v);
  if (!email && !domain) redirect("/settings?suppressie=ongeldig#suppressie");
  const d = db();
  const [exists] = await d.select({ id: schema.suppressions.id }).from(schema.suppressions)
    .where(email ? eq(schema.suppressions.email, email) : eq(schema.suppressions.domain, domain!)).limit(1);
  if (!exists) await d.insert(schema.suppressions).values(email ? { email, reason } : { domain, reason });
  // Lopende reeksen naar dit adres of domein stoppen meteen (niet pas bij de volgende verzendpoging).
  const hit = await d.select({ id: schema.contacts.id }).from(schema.contacts).leftJoin(schema.companies, eq(schema.companies.id, schema.contacts.companyId))
    .where(email ? eq(schema.contacts.email, email) : sql`${schema.companies.domain} = ${domain} or split_part(${schema.contacts.email}, '@', 2) = ${domain}`);
  for (const c of hit) await stopSequence(c.id, "stopped");
  redirect(`/settings?suppressie=${encodeURIComponent(email ?? domain!)}#suppressie`);
}

export async function saveCompanyFields(f: FormData) {
  await requireUser();
  const id = str(f, "companyId")!;
  await db().update(schema.companies).set({
    trigger: str(f, "trigger"), triggerType: str(f, "triggerType"), triggerUrl: str(f, "triggerUrl"),
    currentSolution: str(f, "currentSolution"), notes: str(f, "notes"), updatedAt: sql`now()`,
  }).where(eq(schema.companies.id, id));
  revalidatePath(`/companies/${id}`);
  revalidatePath("/research");
}

export async function researchCompanyAction(f: FormData) {
  await requireUser();
  const id = str(f, "companyId")!;
  await runCompanyResearch(id);
  revalidatePath(`/companies/${id}`);
  revalidatePath("/research");
}

export async function draftHookAction(f: FormData) {
  await requireUser();
  const id = str(f, "contactId")!;
  await draftHook(id, (str(f, "format") as FormatKey) ?? undefined);
  revalidatePath(`/people/${id}`);
  revalidatePath("/research");
}

export async function approveHookAction(f: FormData) {
  const user = await requireUser();
  const id = str(f, "contactId")!;
  const hook = str(f, "hook");
  if (hook) await approveHook(id, hook, user);
  revalidatePath(`/people/${id}`);
  revalidatePath("/research");
}

export async function savePersonNotes(f: FormData) {
  await requireUser();
  const id = str(f, "contactId")!;
  await db().update(schema.contacts).set({ notes: str(f, "notes"), updatedAt: sql`now()` }).where(eq(schema.contacts.id, id));
  revalidatePath(`/people/${id}`);
}

export type CheckState = { lint?: LintResult; ai?: DraftCheck; error?: string; text?: string };
export async function checkDraftAction(_prev: CheckState, f: FormData): Promise<CheckState> {
  await requireUser();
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
  await requireUser();
  const id = str(f, "mailboxId")!;
  const active = f.get("active") === "on";
  await db().update(schema.mailboxes).set({
    fromName: str(f, "fromName"), signature: str(f, "signature"), owner: str(f, "owner")?.toLowerCase() ?? null,
    dailyLimit: int(str(f, "dailyLimit"), 60, 1, 200), active,
    // Weer aanzetten = nieuwe meetperiode voor de bounce-vangrail.
    activatedAt: active ? sql`case when ${schema.mailboxes.active} then ${schema.mailboxes.activatedAt} else now() end` : schema.mailboxes.activatedAt,
  }).where(eq(schema.mailboxes.id, id));
  revalidatePath("/settings");
}

export async function completeTaskAction(f: FormData) {
  await requireUser();
  await completeTask(str(f, "taskId")!, str(f, "outcome") ?? "done");
  const back = str(f, "back");
  if (back?.startsWith("/companies/")) revalidatePath(back);
  revalidatePath("/today");
}

export async function addTaskAction(f: FormData) {
  await requireUser();
  const contactId = str(f, "contactId");
  await addFollowupTask({ contactId, companyId: str(f, "companyId"), title: str(f, "title") ?? "Opvolgen", body: str(f, "body") ?? undefined, dueAt: validDate(str(f, "dueAt")) });
  revalidatePath("/today");
  if (contactId) revalidatePath(`/people/${contactId}`);
}

export async function setLinkedinStatus(f: FormData) {
  await requireUser();
  const contactId = str(f, "contactId")!;
  await db().update(schema.contacts).set({ linkedinStatus: str(f, "status") }).where(eq(schema.contacts.id, contactId));
  revalidatePath(`/people/${contactId}`);
}

/** DNS-mailcheck + labels + tier voor één bedrijf of een hele doelgroep. */
export async function refreshSignalsAction(f: FormData) {
  await requireUser();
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
  await requireUser();
  const id = str(f, "companyId")!;
  const tier = str(f, "tier");
  const labels = (str(f, "labels") ?? "").split(",").map((l) => l.trim().toLowerCase()).filter(Boolean);
  const own = labels.filter((l) => !["stack:", "mail:", "trigger:", "size:", "scan:", "funding:", "sector:", "securitytxt:"].some((p) => l.startsWith(p)));
  await db().update(schema.companies).set({ labels: own, tierManual: !!tier && tier !== "auto", ...(tier && tier !== "auto" ? { tier } : {}) }).where(eq(schema.companies.id, id));
  await recomputeCompany(id);
  revalidatePath(`/companies/${id}`);
}

export async function createTargetGroupFromPreset(f: FormData) {
  await requireUser();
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
  const user = await requireUser();
  const id = str(f, "companyId")!;
  let q: string;
  try {
    if (f.get("confirm") !== "on") throw new Error("Vink aan dat de klant getekend heeft en toestemming gaf.");
    const level = str(f, "level") === "2" ? 2 : 1;
    if (level === 2 && f.get("confirmActive") !== "on") throw new Error("Niveau 2 (actief) alleen als de klant daar expliciet voor tekende: vink dat aan.");
    await startVibeCheck(id, { level, agreementDate: str(f, "agreementDate") ?? "", agreementRef: str(f, "agreementRef"), startedBy: user });
    q = "vc=gestart";
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath(`/companies/${id}`);
  redirect(`/companies/${id}?${q}#vibecheck`);
}

/** Gratis pre-scan starten op basis van de aanvraag (met toestemming) via de website. */
/** Scan zonder uitslag (Securitycheck meldde niets terug): vrijgeven zodat hij opnieuw kan. */
export async function clearVibeCheckRunAction(f: FormData) {
  const user = await requireUser();
  const id = str(f, "companyId")!;
  if (!UUID.test(id)) return;
  await clearVibeCheckRun(id, user);
  revalidatePath(`/companies/${id}`);
  revalidatePath("/vibe-checks");
}
export async function startPrescanAction(f: FormData) {
  const user = await requireUser();
  const id = str(f, "companyId")!;
  let q: string;
  try {
    await startVibeCheck(id, { level: 1, agreementDate: "", startedBy: user, prescan: { ownershipVerified: f.get("ownershipVerified") === "on" } });
    q = "vc=gestart";
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  const to = backWith(str(f, "back"), `/companies/${id}`, q);
  revalidatePath(to.split(/[?#]/)[0]);
  redirect(to);
}

/** Vervolg op de uitslag van de gratis scan: gesprek vastleggen, voorstel gestuurd, of afgevallen. */
export async function freeScanStepAction(f: FormData) {
  const user = await requireUser();
  const id = str(f, "companyId")!;
  const back = backWith(str(f, "back"), `/companies/${id}`, "");
  const step = str(f, "step");
  let q = "";
  try {
    if (step === "meeting") {
      const startsAt = amsterdamToIso(str(f, "startsAt") ?? "");
      if (!startsAt) throw new Error("Vul in wanneer het gesprek is.");
      const [co] = await db().select().from(schema.companies).where(eq(schema.companies.id, id));
      if (!co?.websiteRequest) throw new Error("Geen aanvraag gevonden bij dit bedrijf.");
      await handleMeetingBooked({ email: co.websiteRequest.email, startsAt, source: "manual", externalId: `freescan:${id}:${startsAt}`, payload: { by: user } });
    } else if (step === "proposal" || step === "lost") {
      await closeFreeScan(id, step, user);
    }
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath(back.split(/[?#]/)[0]);
  redirect(q ? backWith(back, back, q) : back);
}

/** Nieuwe Vibe Check voor een klant die getekend heeft: bedrijf (en contact) aanmaken of vinden, fase Vibe check, scan starten. */
export async function newVibeCheckAction(f: FormData) {
  const user = await requireUser();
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
    await startVibeCheck(co.id, { level, agreementDate: str(f, "agreementDate") ?? "", agreementRef: str(f, "agreementRef"), startedBy: user });
    q = `vc=gestart&bedrijf=${co.id}`;
  } catch (e) {
    q = `vcfout=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`;
  }
  revalidatePath("/vibe-checks");
  redirect(`/vibe-checks?${q}`);
}

export async function applyLearningAction(f: FormData) {
  const user = await requireUser();
  await applyLearning(str(f, "id")!, user);
  revalidatePath("/insights");
}

export async function dismissLearning(f: FormData) {
  const user = await requireUser();
  await db().update(schema.learnings).set({ status: "dismissed", decidedBy: user, decidedAt: sql`now()` }).where(eq(schema.learnings.id, str(f, "id")!));
  revalidatePath("/insights");
}

export async function runLearningNow() {
  const user = await requireUser();
  let q = "leren=klaar";
  try {
    const r = await runLearningReport({ by: user });
    if ("skipped" in r && r.skipped) q = `leren=${encodeURIComponent(r.skipped)}`;
  } catch (e) {
    q = `leren=${encodeURIComponent(`Mislukt: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))}`;
  }
  redirect(`/insights?${q}#leren`);
}

export async function removeSuppression(f: FormData) {
  await requireUser();
  const id = str(f, "id");
  if (id && UUID.test(id)) await db().delete(schema.suppressions).where(eq(schema.suppressions.id, id));
  revalidatePath("/settings");
}

/** Vastgelopen verzending: een mens bevestigt of de mail echt weg is (zie Gmail → Verzonden). */
export async function resolveStuckSend(f: FormData) {
  await requireUser();
  const id = str(f, "enrollmentId");
  if (!id || !UUID.test(id)) return;
  const sent = str(f, "outcome") === "sent";
  // Wel verstuurd: deze reeks stopt hier (veilig: liever een opvolging te weinig dan dubbel). Niet verstuurd: opnieuw in de rij.
  await db().update(schema.enrollments).set(sent ? { status: "stopped", sendingAt: null, nextSendAt: null, error: "handmatig: verstuurd, reeks gestopt" }
    : { status: "active", sendingAt: null, nextSendAt: sql`now()`, error: null }).where(and(eq(schema.enrollments.id, id), eq(schema.enrollments.status, "sending")));
  revalidatePath("/settings");
}
