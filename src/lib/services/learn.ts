import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { insightRows, DIMENSIONS, groupBy, isWarm, MIN_N } from "@/lib/insights";
import { learnFromResults } from "@/lib/ai";
import { lintDraft } from "@/lib/playbook";
import { notifySlack, crmUrl } from "@/lib/slack";
import type { LearningAction } from "@/db/schema";

const { learnings, variants, variantSteps, campaigns, mailboxes, replyClassifications } = schema;

/** Onder dit aantal bereikte mensen heeft een rapport geen zin. */
export const MIN_REACHED = 40;

/** Alles waar Claude van kan leren, compact (geen persoonsgegevens behalve reply-samenvattingen). */
export async function gatherEvidence(days = 60) {
  const d = db();
  const rows = await insightRows({ days });
  const dims = DIMENSIONS.map((dim) => ({
    dimensie: dim.name,
    groepen: groupBy(rows, dim.of).filter((g) => g.n >= 5).map((g) => ({ groep: g.label, bereikt: g.n, replies: g.replied, warm: g.warm, negatief: g.negative, bounces: g.bounced })),
  })).filter((x) => x.groepen.length > 1);
  const since = new Date(Date.now() - days * 864e5);
  const replies = await d.select({ label: replyClassifications.label, reason: replyClassifications.reason, summary: replyClassifications.summary, at: replyClassifications.createdAt })
    .from(replyClassifications).where(gte(replyClassifications.createdAt, since)).orderBy(desc(replyClassifications.createdAt)).limit(60);
  const reasons: Record<string, number> = {};
  for (const r of replies) if (r.reason) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  const active = await d.select({ v: variants, campaign: campaigns.name }).from(variants).innerJoin(campaigns, eq(variants.campaignId, campaigns.id))
    .where(and(eq(variants.active, true), eq(campaigns.status, "active")));
  const perVariant = groupBy(rows, (r) => `${r.campaign_id}:${r.vkey}`);
  const teksten = active.map(({ v, campaign }) => {
    const g = perVariant.find((x) => x.label === `${v.campaignId}:${v.key}`);
    return { variant_id: v.id, campagne: campaign, key: v.key, naam: v.name, test: v.testedVariable, angle: v.angle, aanbod: v.offer,
      onderwerp: v.subject, eerste_mail: v.body, bereikt: g?.n ?? 0, warm: g?.warm ?? 0, negatief: g?.negative ?? 0 };
  });
  return {
    periode_dagen: days, totaal_bereikt: rows.length, totaal_warm: rows.filter(isWarm).length, min_n_voor_conclusie: MIN_N,
    dimensies: dims, redenen_nee: reasons,
    replies: replies.map((r) => ({ label: r.label, reden: r.reason, samenvatting: r.summary })),
    actieve_varianten: teksten,
  };
}

/** Leerrapport: Claude analyseert, voorstellen komen als 'open' in /insights. Niets gaat vanzelf live. */
export async function runLearningReport(opts: { by?: string } = {}) {
  const d = db();
  const evidence = await gatherEvidence();
  if (evidence.totaal_bereikt < MIN_REACHED) {
    return { skipped: `Nog te weinig data: ${evidence.totaal_bereikt} mensen bereikt, het rapport heeft er minstens ${MIN_REACHED} nodig.` };
  }
  const r = await learnFromResults(evidence);
  const known = new Map(evidence.actieve_varianten.map((v) => [v.variant_id, v]));
  const [report] = await d.insert(learnings).values({ kind: "insight", title: "Leerrapport", detail: r.summary,
    evidence: r.findings.map((f) => `• ${f.title} (${f.confidence}): ${f.detail} [${f.evidence}]`).join("\n"), action: { type: "note" }, status: "applied", decidedBy: opts.by ?? "cron" }).returning();
  let proposals = 0;
  for (const p of r.proposals) {
    const base = known.get(p.variant_id);
    if (!base) continue; // Claude noemde een variant die niet bestaat: overslaan
    let action: LearningAction;
    let detail = p.why;
    if (p.type === "pause_variant") action = { type: "pause_variant", variantId: p.variant_id };
    else {
      const lint = lintDraft(p.body, { template: true });
      if (lint.issues.some((i) => i.level === "error")) continue;
      if (lint.issues.length) detail += `\n\nLet op: ${lint.issues.map((i) => i.text).join("; ")}`;
      const [v] = await d.select({ campaignId: variants.campaignId }).from(variants).where(eq(variants.id, p.variant_id));
      action = { type: "new_variant", campaignId: v.campaignId, basedOnVariantId: p.variant_id, testedVariable: p.tested_variable, hypothesis: p.hypothesis, name: p.name, subject: p.subject, body: p.body };
    }
    await d.insert(learnings).values({ kind: "proposal", title: p.title, detail, evidence: p.evidence, action });
    proposals++;
  }
  await notifySlack("acquisitie", `:brain: *Leerrapport* (${evidence.totaal_bereikt} bereikt, ${evidence.totaal_warm} warm): ${r.summary}`,
    { Voorstellen: proposals ? `${proposals} klaar om goed te keuren` : "geen" }, crmUrl("/insights#leren"));
  return { reportId: report.id, proposals };
}

/** Eén keer per week (maandag), aangeroepen vanuit de sync-cron. */
export async function weeklyLearningIfDue() {
  const now = new Date();
  if (now.getUTCDay() !== 1) return { skipped: "geen maandag" };
  const [last] = await db().select({ at: learnings.createdAt }).from(learnings).where(and(eq(learnings.kind, "insight"), eq(learnings.title, "Leerrapport")))
    .orderBy(desc(learnings.createdAt)).limit(1);
  if (last && now.getTime() - last.at.getTime() < 6 * 864e5) return { skipped: "deze week al gedaan" };
  // Hooguit één poging per 6 uur: faalt Claude, dan niet elke cron-run opnieuw (en opnieuw betalen).
  const slot = await db().execute(sql`
    insert into locks (name, until) values ('learning:weekly-attempt', now() + interval '6 hours')
    on conflict (name) do update set until = excluded.until where locks.until < now() returning name`);
  if (!slot.rows.length) return { skipped: "vorige poging minder dan 6 uur geleden" };
  return runLearningReport();
}

/** Voorstel toepassen: nieuwe variant (kopie van de basis met nieuwe eerste mail) of variant pauzeren. */
export async function applyLearning(id: string, by: string) {
  const d = db();
  const [l] = await d.select().from(learnings).where(eq(learnings.id, id));
  if (!l || l.status !== "open" || !l.action) throw new Error("Voorstel niet gevonden of al afgehandeld");
  const a = l.action;
  if (a.type === "pause_variant") await d.update(variants).set({ active: false }).where(eq(variants.id, a.variantId));
  if (a.type === "new_variant") {
    const [base] = a.basedOnVariantId ? await d.select().from(variants).where(eq(variants.id, a.basedOnVariantId)) : [];
    const steps = base ? await d.select().from(variantSteps).where(eq(variantSteps.variantId, base.id)).orderBy(variantSteps.stepNo) : [];
    const keys = (await d.select({ key: variants.key }).from(variants).where(eq(variants.campaignId, a.campaignId))).map((x) => x.key);
    const key = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").find((k) => !keys.includes(k)) ?? `X${keys.length}`;
    const [v] = await d.insert(variants).values({
      campaignId: a.campaignId, key, name: a.name, hypothesis: a.hypothesis, testedVariable: a.testedVariable,
      subject: a.subject, body: a.body, format: base?.format ?? "custom", requiresHook: base?.requiresHook ?? false,
      sendVia: base?.sendVia ?? "gmail", angle: base?.angle, offer: base?.offer, tiers: base?.tiers ?? [], roles: base?.roles ?? [],
    }).returning();
    const firstMail = steps.find((s) => s.channel === "email");
    const newSteps = steps.length ? steps.map((s) => ({ variantId: v.id, stepNo: s.stepNo, channel: s.channel, delayDays: s.delayDays,
      body: s === firstMail ? a.body : s.body, subject: s === firstMail ? a.subject : s.subject }))
      : [{ variantId: v.id, stepNo: 1, channel: "email", delayDays: 0, body: a.body, subject: a.subject }];
    await d.insert(variantSteps).values(newSteps);
  }
  await d.update(learnings).set({ status: "applied", decidedBy: by, decidedAt: sql`now()` }).where(eq(learnings.id, id));
  return a;
}

/**
 * Een event hoort bij deze inschrijving (niet bij een eerdere campagne van dezelfde persoon). Oude events zonder
 * enrollment_id tellen alleen mee als ze na de inschrijving vielen.
 */
const EVENT_OF_ENROLLMENT = sql.raw(`(ev.enrollment_id = e.id or (ev.enrollment_id is null and ev.contact_id = e.contact_id and ev.occurred_at >= e.enrolled_at))`);

/**
 * Vangrails: pauzeert automatisch wat de afzender of de naam schaadt, en meldt het.
 * Mailbox: > 4% bounces bij ≥ 40 verstuurd (14 dagen). Variant: > 2% afmeldingen/spam of ≥ 2 spamklachten bij ≥ 40 bereikt.
 * Alleen sinds de laatste keer aanzetten: wie een gepauzeerde variant/mailbox na een fix weer aanzet, begint met een schone lei.
 */
export async function runGuardrails() {
  const d = db();
  const since = new Date(Date.now() - 14 * 864e5);
  const out: string[] = [];
  const boxes = await d.execute(sql`
    select m.id, m.email,
      count(distinct case when ev.type = 'sent' then e.id end)::int as sent,
      count(distinct case when ev.type = 'bounced' then e.id end)::int as bounced
    from mailboxes m join enrollments e on e.mailbox_id = m.id
    join events ev on ${EVENT_OF_ENROLLMENT} and ev.occurred_at >= greatest(${since}, m.activated_at)
    where m.active group by m.id`);
  for (const b of boxes.rows as { id: string; email: string; sent: number; bounced: number }[]) {
    if (b.sent < 40 || b.bounced / b.sent <= 0.04) continue;
    await d.update(mailboxes).set({ active: false }).where(eq(mailboxes.id, b.id));
    const msg = `Mailbox ${b.email} gepauzeerd: ${b.bounced} van ${b.sent} mails bounceten (${Math.round((b.bounced / b.sent) * 100)}%) in 14 dagen.`;
    await d.insert(learnings).values({ kind: "guardrail", title: `Mailbox ${b.email} gepauzeerd`, detail: `${msg} Te veel bounces schaadt je afzendernaam. Controleer de e-mailadressen (alleen 'verified' mailen) en zet de mailbox daarna weer aan in Instellingen.`, evidence: `${b.bounced}/${b.sent}`, action: { type: "note" }, status: "applied", decidedBy: "vangrail" });
    await notifySlack("acquisitie", `:octagonal_sign: ${msg}`, {}, crmUrl("/settings"));
    out.push(msg);
  }
  const vs = await d.execute(sql`
    select v.id, v.key, v.name, c.name as campaign,
      count(distinct case when ev.type = 'sent' then e.id end)::int as sent,
      count(distinct case when ev.type in ('unsubscribed', 'spam_complaint') then e.id end)::int as unsub,
      count(distinct case when ev.type = 'spam_complaint' then e.id end)::int as spam
    from variants v join campaigns c on c.id = v.campaign_id join enrollments e on e.variant_id = v.id
    join events ev on ${EVENT_OF_ENROLLMENT} and ev.occurred_at >= greatest(${since}, v.activated_at)
    where v.active group by v.id, c.name`);
  for (const v of vs.rows as { id: string; key: string; name: string; campaign: string; sent: number; unsub: number; spam: number }[]) {
    if (v.sent < 40 || (v.unsub / v.sent <= 0.02 && v.spam < 2)) continue;
    await d.update(variants).set({ active: false }).where(eq(variants.id, v.id));
    const msg = `Variant ${v.key} (${v.name}) in ${v.campaign} gepauzeerd: ${v.unsub} afmeldingen/spamklachten op ${v.sent} verstuurd.`;
    await d.insert(learnings).values({ kind: "guardrail", title: `Variant ${v.key} gepauzeerd`, detail: `${msg} Pas de tekst aan of laat hem uit.`, evidence: `${v.unsub}/${v.sent}`, action: { type: "note" }, status: "applied", decidedBy: "vangrail" });
    await notifySlack("acquisitie", `:octagonal_sign: ${msg}`, {}, crmUrl("/insights#leren"));
    out.push(msg);
  }
  return out;
}

export async function openLearnings() {
  return db().select().from(learnings).where(inArray(learnings.status, ["open"])).orderBy(desc(learnings.createdAt));
}
export async function recentLearnings(limit = 20) {
  return db().select().from(learnings).orderBy(desc(learnings.createdAt)).limit(limit);
}
export async function reasonCounts(days = 90) {
  const since = new Date(Date.now() - days * 864e5);
  return db().select({ reason: replyClassifications.reason, n: sql<number>`count(*)::int` }).from(replyClassifications)
    .where(and(gte(replyClassifications.createdAt, since), sql`${replyClassifications.reason} is not null`)).groupBy(replyClassifications.reason);
}
