import { and, asc, eq, gte, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { Gmail, buildRaw, exchangeCode, header, plainText, refreshAccessToken, stripQuoted } from "@/lib/gmail";
import { addBusinessDays, hasUnfilled, inSendWindow, render } from "@/lib/schedule";
import { handleReply, recordEvent } from "./events";
import { stopCompany, stopSequence } from "./stop";
import { buildVars, colleagueOf } from "@/lib/vars";

const { mailboxes, enrollments, contacts, companies, variants, variantSteps, messages, suppressions } = schema;
const PER_RUN_PER_MAILBOX = 4; // cron elke 15 min → max ±16/uur: een menselijk tempo

export async function connectMailbox(code: string, origin: string) {
  const tok = await exchangeCode(code, origin);
  if (!tok.refresh_token) throw new Error("Google gaf geen refresh token terug. Verwijder de app-toegang in je Google-account en koppel opnieuw.");
  const profile = await new Gmail(tok.access_token!).profile();
  const email = profile.emailAddress.toLowerCase();
  // Eigenaar = het deel vóór de @ (kevin@… → kevin), gelijk aan de loginnaam in CRM_USERS. Aan te passen in Instellingen.
  await db().insert(mailboxes).values({ email, owner: email.split("@")[0], fromName: email.split("@")[0].replace(/^./, (c) => c.toUpperCase()), refreshTokenEnc: encrypt(tok.refresh_token) })
    .onConflictDoUpdate({ target: mailboxes.email, set: { refreshTokenEnc: encrypt(tok.refresh_token), active: true } });
  return email;
}

async function client(mb: typeof mailboxes.$inferSelect) {
  return new Gmail(await refreshAccessToken(decrypt(mb.refreshTokenEnc)));
}

/** Verstuurt de mails die nu aan de beurt zijn, binnen het venster en de daglimiet per mailbox. */
export async function sendDue(now = new Date()) {
  if (!inSendWindow(now)) return { skipped: "buiten verzendvenster" };
  const d = db();
  const result: Record<string, unknown>[] = [];
  for (const mb of await d.select().from(mailboxes).where(eq(mailboxes.active, true))) {
    const [{ today }] = await d.select({ today: sql<number>`count(*)::int` }).from(messages)
      .where(and(eq(messages.mailboxId, mb.id), eq(messages.direction, "out"), sql`${messages.at} > date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'`));
    const budget = Math.min(PER_RUN_PER_MAILBOX, mb.dailyLimit - today);
    if (budget <= 0) { result.push({ mailbox: mb.email, skipped: "daglimiet" }); continue; }

    const due = await d.select({ e: enrollments, c: contacts, co: companies, v: variants }).from(enrollments)
      .innerJoin(contacts, eq(contacts.id, enrollments.contactId))
      .leftJoin(companies, eq(companies.id, contacts.companyId))
      .innerJoin(variants, eq(variants.id, enrollments.variantId))
      .where(and(eq(enrollments.status, "active"), eq(enrollments.mailboxId, mb.id), isNotNull(enrollments.nextSendAt), lte(enrollments.nextSendAt, now)))
      .orderBy(asc(enrollments.nextSendAt)).limit(budget);
    if (!due.length) continue;

    const gmail = await client(mb);
    let sent = 0;
    for (const { e, c, co, v } of due) {
      const stop = async (status: string, error?: string) => d.update(enrollments).set({ status, error: error ?? null, nextSendAt: null }).where(eq(enrollments.id, e.id));
      try {
        if (!c.email || c.stage === "do_not_contact") { await stop("stopped", "niet (meer) mailbaar"); continue; }
        const [supp] = await d.select({ id: suppressions.id }).from(suppressions)
          .where(or(eq(suppressions.email, c.email), co?.domain ? eq(suppressions.domain, co.domain) : sql`false`)).limit(1);
        if (supp) { await stop("stopped", "op suppressielijst"); continue; }
        const [step] = await d.select().from(variantSteps).where(and(eq(variantSteps.variantId, v.id), eq(variantSteps.stepNo, e.nextStepNo ?? 1)));
        if (!step) { await stop("finished"); continue; }
        if (step.channel !== "email") continue; // LinkedIn/bellen: wordt een taak op Vandaag (materializeTasks)

        const vars = buildVars(c, co, e.hookSnapshot, await colleagueOf(c));
        const firstMail = !e.gmailThreadId;
        const body = render(step.body, vars) + (mb.signature ? `\n\n${mb.signature}` : "");
        const subject = firstMail || !e.subject ? render(step.subject ?? v.subject ?? "", vars) : (e.subject.startsWith("Re:") ? e.subject : `Re: ${e.subject}`);
        if (!subject || hasUnfilled(body) || hasUnfilled(subject)) { await stop("failed", "onderwerp leeg of onvervulde {{variabele}} in de tekst"); continue; }

        const { raw, messageId } = buildRaw({ from: mb.email, fromName: mb.fromName, to: c.email, subject, body, inReplyTo: e.lastRfcMessageId });
        const res = await gmail.send(raw, e.gmailThreadId);
        await d.insert(messages).values({ contactId: c.id, enrollmentId: e.id, mailboxId: mb.id, direction: "out", stepNo: step.stepNo, gmailMessageId: res.id, gmailThreadId: res.threadId, rfcMessageId: messageId, fromEmail: mb.email, toEmail: c.email, subject, body });
        await recordEvent({ contactId: c.id, type: "sent", source: "gmail", externalId: res.id, enrollmentId: e.id, payload: { subject, step: step.stepNo } });

        const [next] = await d.select().from(variantSteps).where(and(eq(variantSteps.variantId, v.id), eq(variantSteps.stepNo, step.stepNo + 1)));
        await d.update(enrollments).set({
          gmailThreadId: res.threadId, lastRfcMessageId: messageId, subject: firstMail ? subject : e.subject,
          nextStepNo: next ? next.stepNo : null, nextSendAt: next ? addBusinessDays(now, next.delayDays) : null, status: next ? "active" : "finished",
        }).where(eq(enrollments.id, e.id));
        if (firstMail) await d.update(contacts).set({ stage: sql`case when ${contacts.stage} = 'sourced' then 'contacted'::stage else ${contacts.stage} end`, updatedAt: sql`now()` }).where(eq(contacts.id, c.id));
        sent++;
      } catch (err) {
        await d.update(enrollments).set({ error: err instanceof Error ? err.message.slice(0, 500) : String(err) }).where(eq(enrollments.id, e.id));
      }
    }
    result.push({ mailbox: mb.email, sent });
  }
  return result;
}

const BOUNCE_FROM = /mailer-daemon|postmaster|mail delivery (subsystem|system)/i;

/** Leest nieuwe inkomende mail: replies (stoppen de reeks + Claude-label + Slack) en bounces. */
export async function syncInbox() {
  const d = db();
  const out: Record<string, unknown>[] = [];
  for (const mb of await d.select().from(mailboxes).where(eq(mailboxes.active, true))) {
    const gmail = await client(mb);
    const { messages: list = [] } = await gmail.list("in:inbox newer_than:4d -from:me", 100);
    const known = list.length ? new Set((await d.select({ id: messages.gmailMessageId }).from(messages)
      .where(inArray(messages.gmailMessageId, list.map((m) => m.id)))).map((r) => r.id)) : new Set<string>();
    let replies = 0, bounces = 0;
    for (const item of list) {
      if (known.has(item.id)) continue;
      const m = await gmail.get(item.id);
      const from = (header(m, "From") ?? "").toLowerCase();
      const fromEmail = from.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0] ?? from;
      const text = plainText(m);
      const at = m.internalDate ? new Date(Number(m.internalDate)) : new Date();

      // 1) bounce?
      if (BOUNCE_FROM.test(from)) {
        const [enr] = await d.select().from(enrollments).where(eq(enrollments.gmailThreadId, m.threadId)).limit(1);
        let contactId = enr?.contactId ?? null;
        if (!contactId) {
          const addr = text.match(/(?:Final-Recipient:.*?;|to\s|naar\s)\s*<?([\w.+-]+@[\w.-]+\.\w+)/i)?.[1]?.toLowerCase();
          if (addr) contactId = (await d.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, addr)).limit(1))[0]?.id ?? null;
        }
        await d.insert(messages).values({ contactId, enrollmentId: enr?.id, mailboxId: mb.id, direction: "in", gmailMessageId: m.id, gmailThreadId: m.threadId, fromEmail, subject: header(m, "Subject"), body: text.slice(0, 5000), at }).onConflictDoNothing();
        if (contactId) {
          await recordEvent({ contactId, type: "bounced", source: "gmail", externalId: m.id, enrollmentId: enr?.id, occurredAt: at });
          await stopSequence(contactId, "stopped");
          await d.update(enrollments).set({ error: "bounce" }).where(and(eq(enrollments.contactId, contactId), eq(enrollments.status, "stopped")));
          bounces++;
        }
        continue;
      }

      // 2) reply in een van onze gesprekken, of van een bekend contact
      let [enr] = await d.select().from(enrollments).where(eq(enrollments.gmailThreadId, m.threadId)).limit(1);
      let contactId = enr?.contactId ?? null;
      if (!contactId) {
        const [c] = await d.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, fromEmail)).limit(1);
        contactId = c?.id ?? null;
        if (contactId) [enr] = await d.select().from(enrollments).where(eq(enrollments.contactId, contactId)).limit(1);
      }
      if (!contactId) continue; // gewone mail, niet van een prospect: negeren

      const reply = stripQuoted(text) || text.slice(0, 2000);
      await d.insert(messages).values({ contactId, enrollmentId: enr?.id, mailboxId: mb.id, direction: "in", gmailMessageId: m.id, gmailThreadId: m.threadId, fromEmail, subject: header(m, "Subject"), body: reply.slice(0, 10000), at }).onConflictDoNothing();
      // eerst stoppen: nooit een opvolgmail sturen naar iemand die al antwoordde
      await stopSequence(contactId, "replied");
      const cls = await handleReply({ contactId, text: reply, subject: header(m, "Subject") ?? undefined, source: "gmail", externalId: m.id, enrollmentId: enr?.id ?? null })
        .catch((err) => { console.error("[syncInbox] classificatie mislukt", err); return null; });
      if (!cls) await stopCompany(contactId, "replied"); // geen label = veilig kiezen: niemand bij dit bedrijf meer mailen
      // afwezigheidsmelding: reeks over 5 werkdagen hervatten
      if (cls?.label === "ooo" && enr?.nextStepNo) {
        await d.update(enrollments).set({ status: "active", nextSendAt: addBusinessDays(new Date(), 5) }).where(eq(enrollments.id, enr.id));
      }
      replies++;
    }
    await d.update(mailboxes).set({ lastSyncAt: sql`now()` }).where(eq(mailboxes.id, mb.id));
    out.push({ mailbox: mb.email, checked: list.length, replies, bounces });
  }
  return out;
}

export async function sentTodayByMailbox() {
  return db().select({ mailboxId: messages.mailboxId, n: sql<number>`count(*)::int` }).from(messages)
    .where(and(eq(messages.direction, "out"), gte(messages.at, sql`date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'`)))
    .groupBy(messages.mailboxId);
}
