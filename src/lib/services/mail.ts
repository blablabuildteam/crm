import { and, asc, eq, gte, inArray, isNotNull, lt, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { Gmail, GmailError, buildRaw, exchangeCode, header, plainText, refreshAccessToken, stripQuoted } from "@/lib/gmail";
import { addBusinessDays, hasUnfilled, inSendWindow, render } from "@/lib/schedule";
import { emailDomain, isFreeMail, normEmail } from "@/lib/domain";
import { handleReply, recordEvent } from "./events";
import { stopCompany, stopSequence } from "./stop";
import { buildVars, colleagueOf } from "@/lib/vars";

const { mailboxes, enrollments, contacts, companies, campaigns, variants, variantSteps, messages, suppressions, seenMessages } = schema;
const PER_RUN_PER_MAILBOX = 4; // cron elke 15 min → max ±16/uur: een menselijk tempo
export const MAX_ATTEMPTS = 3;
/** Niet versturen als de inbox van deze mailbox langer dan dit niet gelezen is: we willen nooit een opvolging sturen naar iemand die al antwoordde. */
export const SYNC_FRESH_MINUTES = 40;
/** Contacten in deze fase krijgen nooit (meer) een koude mail. */
const MAILABLE_STAGES = ["sourced", "contacted", "engaged"] as const;
const COMPANY_BLOCKED = ["positive", "vibe_check", "proposal", "won", "lost", "do_not_contact"];

export async function connectMailbox(code: string, origin: string) {
  const tok = await exchangeCode(code, origin);
  if (!tok.refresh_token) throw new Error("Google gaf geen refresh token terug. Verwijder de app-toegang in je Google-account en koppel opnieuw.");
  const profile = await new Gmail(tok.access_token!).profile();
  const email = profile.emailAddress.toLowerCase();
  // Eigenaar = het deel vóór de @ (kevin@… → kevin), gelijk aan de loginnaam in CRM_USERS. Aan te passen in Instellingen.
  // Opnieuw koppelen ververst alleen het token: een mailbox die (door een vangrail) op pauze staat, blijft op pauze.
  await db().insert(mailboxes).values({ email, owner: email.split("@")[0], fromName: email.split("@")[0].replace(/^./, (c) => c.toUpperCase()), refreshTokenEnc: encrypt(tok.refresh_token) })
    .onConflictDoUpdate({ target: mailboxes.email, set: { refreshTokenEnc: encrypt(tok.refresh_token), lastError: null, lastErrorAt: null } });
  return email;
}

async function client(mb: typeof mailboxes.$inferSelect) {
  return new Gmail(await refreshAccessToken(decrypt(mb.refreshTokenEnc)));
}

async function mailboxError(id: string, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const human = /invalid_grant|Token has been expired or revoked/i.test(msg)
    ? "Google-toegang ingetrokken of verlopen: koppel deze mailbox opnieuw (Instellingen)." : msg;
  await db().update(mailboxes).set({ lastError: human.slice(0, 500), lastErrorAt: sql`now()` }).where(eq(mailboxes.id, id));
  return human;
}

/** Is dit adres (of zijn domein, of het domein van het bedrijf) gesuppressed? */
export async function isSuppressed(email: string | null | undefined, companyDomain?: string | null) {
  const e = normEmail(email), domains = [emailDomain(e), companyDomain].filter((x): x is string => !!x);
  if (!e && !domains.length) return false;
  const [row] = await db().select({ id: suppressions.id }).from(suppressions)
    .where(or(e ? eq(suppressions.email, e) : sql`false`, domains.length ? inArray(suppressions.domain, domains) : sql`false`)).limit(1);
  return !!row;
}

/**
 * Verstuurt de mails die nu aan de beurt zijn, binnen het venster en de daglimiet per mailbox.
 * Veiligheid tegen dubbel versturen: elke mail wordt eerst "geclaimd" (status sending) en pas daarna verstuurd.
 * Lukt het afronden na het versturen niet, dan blijft hij op sending staan (zichtbaar in Instellingen) en gaat hij nooit vanzelf opnieuw.
 */
export async function sendDue(now = new Date()) {
  if (!inSendWindow(now)) return { skipped: "buiten verzendvenster" };
  const d = db();
  const result: Record<string, unknown>[] = [];
  for (const mb of await d.select().from(mailboxes).where(eq(mailboxes.active, true))) {
    try {
      if (!mb.lastSyncAt || now.getTime() - mb.lastSyncAt.getTime() > SYNC_FRESH_MINUTES * 60_000) {
        result.push({ mailbox: mb.email, skipped: "inbox niet recent gelezen (eerst replies checken)" });
        continue;
      }
      const [{ today }] = await d.select({ today: sql<number>`count(*)::int` }).from(messages)
        .where(and(eq(messages.mailboxId, mb.id), eq(messages.direction, "out"), sql`${messages.at} > date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'`));
      const budget = Math.min(PER_RUN_PER_MAILBOX, mb.dailyLimit - today);
      if (budget <= 0) { result.push({ mailbox: mb.email, skipped: "daglimiet" }); continue; }

      const due = await d.select({ e: enrollments, c: contacts, co: companies, v: variants, step: variantSteps }).from(enrollments)
        .innerJoin(contacts, eq(contacts.id, enrollments.contactId))
        .leftJoin(companies, eq(companies.id, contacts.companyId))
        .innerJoin(variants, eq(variants.id, enrollments.variantId))
        .innerJoin(campaigns, eq(campaigns.id, enrollments.campaignId))
        .leftJoin(variantSteps, and(eq(variantSteps.variantId, enrollments.variantId), eq(variantSteps.stepNo, enrollments.nextStepNo)))
        .where(and(
          eq(enrollments.status, "active"), eq(enrollments.mailboxId, mb.id), isNotNull(enrollments.nextSendAt), lte(enrollments.nextSendAt, now),
          eq(campaigns.status, "active"), eq(variants.active, true),
          // LinkedIn-/belstappen worden taken (materializeTasks) en bezetten geen verzendplek
          or(eq(variantSteps.channel, "email"), sql`${variantSteps.id} is null`),
        ))
        .orderBy(asc(enrollments.nextSendAt)).limit(budget);
      if (!due.length) { result.push({ mailbox: mb.email, sent: 0 }); continue; }

      let gmail: Gmail;
      try { gmail = await client(mb); } catch (err) { result.push({ mailbox: mb.email, error: await mailboxError(mb.id, err) }); continue; }
      let sent = 0, failed = 0;
      for (const { e, c, co, v, step } of due) {
        // 1) claimen: alleen wie deze update wint, verstuurt
        const claimed = await d.update(enrollments).set({ status: "sending", sendingAt: now })
          .where(and(eq(enrollments.id, e.id), eq(enrollments.status, "active"), eq(enrollments.nextSendAt, e.nextSendAt!))).returning({ id: enrollments.id });
        if (!claimed.length) continue;
        const stop = (status: string, error?: string) => d.update(enrollments).set({ status, error: error ?? null, nextSendAt: null, sendingAt: null }).where(eq(enrollments.id, e.id));

        // 2) checks die vlak voor verzending nog kunnen veranderen
        if (!step) { await stop("finished"); continue; }
        if (!c.email || !(MAILABLE_STAGES as readonly string[]).includes(c.stage) || COMPANY_BLOCKED.includes(co?.stage ?? "")) { await stop("stopped", "niet (meer) mailbaar: gesprek loopt al of afgemeld"); continue; }
        if (await isSuppressed(c.email, co?.domain)) { await stop("stopped", "op suppressielijst"); continue; }
        const vars = buildVars(c, co, e.hookSnapshot, await colleagueOf(c));
        const firstMail = !e.gmailThreadId;
        const body = render(step.body, vars) + (mb.signature ? `\n\n${mb.signature}` : "");
        const subject = firstMail || !e.subject ? render(step.subject ?? v.subject ?? "", vars) : (e.subject.startsWith("Re:") ? e.subject : `Re: ${e.subject}`);
        if (!subject || hasUnfilled(body) || hasUnfilled(subject)) { await stop("failed", "onderwerp leeg of onvervulde {{variabele}} in de tekst"); continue; }

        // 3) versturen. Mislukt dit, dan is er niets verstuurd: opnieuw proberen met pauze, na 3 keer (of bij een blijvende fout) stoppen.
        const { raw, messageId } = buildRaw({ from: mb.email, fromName: mb.fromName, to: c.email, subject, body, inReplyTo: e.lastRfcMessageId });
        let res: { id: string; threadId: string };
        try {
          res = await gmail.send(raw, e.gmailThreadId);
        } catch (err) {
          const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
          const attempts = e.attempts + 1;
          const permanent = err instanceof GmailError && err.status >= 400 && err.status < 500 && err.status !== 429;
          if (permanent || attempts >= MAX_ATTEMPTS) await d.update(enrollments).set({ status: "failed", error: msg, attempts, sendingAt: null, nextSendAt: null }).where(eq(enrollments.id, e.id));
          else await d.update(enrollments).set({ status: "active", error: msg, attempts, sendingAt: null, nextSendAt: new Date(now.getTime() + attempts * 30 * 60_000) }).where(eq(enrollments.id, e.id));
          if (err instanceof GmailError && err.status === 401) { await mailboxError(mb.id, err); break; }
          failed++;
          continue;
        }

        // 4) vastleggen. Gaat hier iets mis, dan blijft de inschrijving op "sending" (nooit vanzelf opnieuw versturen).
        try {
          const rfcId = (await gmail.messageId(res.id).catch(() => null)) ?? messageId; // Gmail kan het Message-ID herschrijven
          await d.insert(messages).values({ contactId: c.id, enrollmentId: e.id, mailboxId: mb.id, direction: "out", stepNo: step.stepNo, gmailMessageId: res.id, gmailThreadId: res.threadId, rfcMessageId: rfcId, fromEmail: mb.email, toEmail: c.email, subject, body }).onConflictDoNothing();
          await recordEvent({ contactId: c.id, type: "sent", source: "gmail", externalId: res.id, enrollmentId: e.id, payload: { subject, step: step.stepNo } });
          const [next] = await d.select().from(variantSteps).where(and(eq(variantSteps.variantId, v.id), eq(variantSteps.stepNo, step.stepNo + 1)));
          await d.update(enrollments).set({
            gmailThreadId: res.threadId, lastRfcMessageId: rfcId, subject: firstMail ? subject : e.subject, attempts: 0, error: null, sendingAt: null,
            nextStepNo: next ? next.stepNo : null, nextSendAt: next ? addBusinessDays(now, next.delayDays) : null, status: next ? "active" : "finished",
          }).where(eq(enrollments.id, e.id));
          if (firstMail) await d.update(contacts).set({ stage: sql`case when ${contacts.stage} = 'sourced' then 'contacted'::stage else ${contacts.stage} end`, updatedAt: sql`now()` }).where(eq(contacts.id, c.id));
        } catch (err) {
          await d.update(enrollments).set({ error: `verstuurd (Gmail ${res.id}), maar vastleggen mislukte: ${err instanceof Error ? err.message : err}`.slice(0, 500) }).where(eq(enrollments.id, e.id)).catch(() => {});
        }
        sent++;
      }
      result.push({ mailbox: mb.email, sent, failed });
    } catch (err) {
      result.push({ mailbox: mb.email, error: await mailboxError(mb.id, err).catch(() => String(err)) });
    }
  }
  return result;
}

const BOUNCE_FROM = /mailer-daemon|postmaster|mail delivery (subsystem|system)/i;
/** Alles wat binnenkomt, ook als het al gearchiveerd is (in:inbox mist replies die iemand al wegklikte). */
const INBOX_QUERY = "newer_than:7d -from:me -in:sent -in:drafts -in:chats -in:spam -in:trash";
const MAX_PER_SYNC = 300;

/** Leest nieuwe inkomende mail: replies (stoppen de reeks + Claude-label + Slack) en bounces. Een fout bij één mailbox of bericht houdt de rest niet tegen. */
export async function syncInbox() {
  const d = db();
  const out: Record<string, unknown>[] = [];
  for (const mb of await d.select().from(mailboxes).where(eq(mailboxes.active, true))) {
    try {
      const gmail = await client(mb);
      const list: { id: string; threadId: string }[] = [];
      let pageToken: string | undefined;
      do {
        const page = await gmail.list(INBOX_QUERY, 100, pageToken);
        list.push(...(page.messages ?? []));
        pageToken = page.nextPageToken;
      } while (pageToken && list.length < MAX_PER_SYNC);
      const ids = list.map((m) => m.id);
      const known = new Set<string>();
      if (ids.length) {
        for (const r of await d.select({ id: messages.gmailMessageId }).from(messages).where(inArray(messages.gmailMessageId, ids))) known.add(r.id!);
        for (const r of await d.select({ id: seenMessages.gmailMessageId }).from(seenMessages).where(inArray(seenMessages.gmailMessageId, ids))) known.add(r.id);
      }
      let replies = 0, bounces = 0, errors = 0;
      for (const item of list) {
        if (known.has(item.id)) continue;
        try {
          const r = await processIncoming(gmail, mb, item.id);
          if (r === "reply") replies++;
          if (r === "bounce") bounces++;
        } catch (err) {
          errors++;
          console.error(`[syncInbox] ${mb.email} bericht ${item.id}`, err);
        }
      }
      // Alleen een geslaagde ronde telt als "gelezen": anders verstuurt sendDue niets vanuit deze mailbox.
      if (!errors) await d.update(mailboxes).set({ lastSyncAt: sql`now()`, lastError: null, lastErrorAt: null }).where(eq(mailboxes.id, mb.id));
      else await mailboxError(mb.id, `${errors} bericht(en) konden niet verwerkt worden; volgende ronde opnieuw`);
      out.push({ mailbox: mb.email, checked: list.length, replies, bounces, errors });
    } catch (err) {
      out.push({ mailbox: mb.email, error: await mailboxError(mb.id, err).catch(() => String(err)) });
    }
  }
  return out;
}

/** Verwerkt één inkomend bericht. Het bericht wordt pas als "bekend" opgeslagen nadat de reeks gestopt is. */
async function processIncoming(gmail: Gmail, mb: typeof mailboxes.$inferSelect, id: string): Promise<"reply" | "bounce" | "ignored"> {
  const d = db();
  const m = await gmail.get(id);
  const from = (header(m, "From") ?? "").toLowerCase();
  const fromEmail = normEmail(from.match(/[\w.+'-]+@[\w.-]+\.\w+/)?.[0]) ?? from;
  const text = plainText(m);
  const at = m.internalDate ? new Date(Number(m.internalDate)) : new Date();
  const ignore = async () => { await d.insert(seenMessages).values({ gmailMessageId: m.id, mailboxId: mb.id }).onConflictDoNothing(); return "ignored" as const; };

  // 1) bounce?
  if (BOUNCE_FROM.test(from)) {
    const [enr] = await d.select().from(enrollments).where(eq(enrollments.gmailThreadId, m.threadId)).limit(1);
    let contactId = enr?.contactId ?? null;
    if (!contactId) {
      const addr = normEmail(text.match(/(?:Final-Recipient:.*?;|to\s|naar\s)\s*<?([\w.+'-]+@[\w.-]+\.\w+)/i)?.[1]);
      if (addr) contactId = (await d.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, addr)).limit(1))[0]?.id ?? null;
    }
    if (!contactId) return ignore();
    await stopSequence(contactId, "stopped");
    await d.update(enrollments).set({ error: "bounce" }).where(and(eq(enrollments.contactId, contactId), eq(enrollments.status, "stopped")));
    await recordEvent({ contactId, type: "bounced", source: "gmail", externalId: m.id, enrollmentId: enr?.id, occurredAt: at });
    await d.insert(messages).values({ contactId, enrollmentId: enr?.id, mailboxId: mb.id, direction: "in", gmailMessageId: m.id, gmailThreadId: m.threadId, fromEmail, subject: header(m, "Subject"), body: text.slice(0, 5000), at }).onConflictDoNothing();
    return "bounce";
  }

  // 2) reply in een van onze gesprekken, van een bekend contact, of van een collega op hetzelfde domein
  let [enr] = await d.select().from(enrollments).where(eq(enrollments.gmailThreadId, m.threadId)).limit(1);
  let contactId = enr?.contactId ?? null;
  let viaColleague = false;
  if (!contactId) {
    const [c] = await d.select({ id: contacts.id }).from(contacts).where(eq(contacts.email, fromEmail)).limit(1);
    contactId = c?.id ?? null;
    if (contactId) [enr] = await d.select().from(enrollments).where(eq(enrollments.contactId, contactId)).orderBy(sql`${enrollments.enrolledAt} desc`).limit(1);
  }
  if (!contactId && !isFreeMail(fromEmail)) {
    // Iemand anders van hetzelfde bedrijf (bv. de CEO antwoordt op een doorgestuurde mail): dan stopt het hele bedrijf.
    const dom = emailDomain(fromEmail);
    const [row] = dom ? await d.select({ e: enrollments }).from(enrollments).innerJoin(contacts, eq(contacts.id, enrollments.contactId))
      .innerJoin(companies, eq(companies.id, contacts.companyId)).where(eq(companies.domain, dom)).orderBy(sql`${enrollments.enrolledAt} desc`).limit(1) : [];
    if (row) { enr = row.e; contactId = row.e.contactId; viaColleague = true; }
  }
  if (!contactId) return ignore(); // gewone mail, niet van een prospect

  const reply = stripQuoted(text) || text.slice(0, 2000);
  const priorStatus = enr?.status;
  // eerst stoppen: nooit een opvolgmail sturen naar iemand die al antwoordde. Antwoordt een collega, dan meteen het hele bedrijf.
  if (viaColleague) await stopCompany(contactId, "replied");
  else await stopSequence(contactId, "replied");
  const cls = await handleReply({ contactId, text: viaColleague ? `[Antwoord van ${fromEmail}]\n${reply}` : reply, subject: header(m, "Subject") ?? undefined, source: "gmail", externalId: m.id, enrollmentId: enr?.id ?? null })
    .catch((err) => { console.error("[syncInbox] classificatie mislukt", err); return null; });
  if (!cls) await stopCompany(contactId, "replied"); // geen label = veilig kiezen: niemand bij dit bedrijf meer mailen
  // Afwezigheidsmelding van het contact zelf: alleen een reeks die echt liep hervat over 5 werkdagen (nooit een gestopte of gebouncte).
  if (cls?.label === "ooo" && !viaColleague && enr?.nextStepNo && (priorStatus === "active" || priorStatus === "waiting_task")) {
    await d.update(enrollments).set({ status: "active", nextSendAt: addBusinessDays(new Date(), 5) }).where(and(eq(enrollments.id, enr.id), eq(enrollments.status, "replied")));
  }
  await d.insert(messages).values({ contactId, enrollmentId: enr?.id, mailboxId: mb.id, direction: "in", gmailMessageId: m.id, gmailThreadId: m.threadId, fromEmail, subject: header(m, "Subject"), body: reply.slice(0, 10000), at }).onConflictDoNothing();
  return "reply";
}

export async function sentTodayByMailbox() {
  return db().select({ mailboxId: messages.mailboxId, n: sql<number>`count(*)::int` }).from(messages)
    .where(and(eq(messages.direction, "out"), gte(messages.at, sql`date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'`)))
    .groupBy(messages.mailboxId);
}

/** Inschrijvingen die verstuurd zijn maar niet afgerond (of een claim die bleef hangen): een mens beslist. */
export async function stuckSends() {
  return db().select({ e: enrollments, c: contacts }).from(enrollments).innerJoin(contacts, eq(contacts.id, enrollments.contactId))
    .where(and(eq(enrollments.status, "sending"), lt(enrollments.sendingAt, sql`now() - interval '20 minutes'`)));
}
