import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { makeCampaign, makeCompany, makeContact, makeEnrollment, makeMailbox } from "../support/db";
import { mockMailWorld } from "../support/gmail";

const classify = vi.fn();
vi.mock("@/lib/ai", async (orig) => ({ ...(await orig<typeof import("@/lib/ai")>()), classifyReply: (...a: unknown[]) => classify(...a) }));

const { sendDue, syncInbox, MAX_ATTEMPTS } = await import("@/lib/services/mail");
const { withLock } = await import("@/lib/lock");

/** Woensdag 30 dec 2026 10:00 NL: binnen het verzendvenster, geen feestdag. */
const NOW = new Date("2026-12-30T09:00:00Z");
const { enrollments, messages, events, suppressions, mailboxes, contacts, companies } = schema;

async function setup(opts: { steps?: NonNullable<Parameters<typeof makeCampaign>[0]>["steps"] } = {}) {
  const mb = await makeMailbox({ lastSyncAt: NOW });
  const { campaign, variant } = await makeCampaign({ steps: opts.steps });
  const company = await makeCompany({ name: "Acme", domain: "acme.test" });
  const contact = await makeContact({ companyId: company.id, firstName: "Sanne", email: "sanne@acme.test" });
  const enr = await makeEnrollment({ contactId: contact.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id, nextSendAt: new Date(NOW.getTime() - 60_000) });
  return { mb, campaign, variant, company, contact, enr };
}
const enrollment = async (id: string) => (await db().select().from(enrollments).where(eq(enrollments.id, id)))[0];

beforeEach(() => { classify.mockReset(); });

describe("sendDue: versturen", () => {
  it("verstuurt stap 1, legt alles vast en plant stap 2 op een werkdag", async () => {
    const w = mockMailWorld();
    const { enr, contact } = await setup();
    const r = await sendDue(NOW);
    expect(r).toEqual([expect.objectContaining({ sent: 1, failed: 0 })]);
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0].decoded).toContain("To: sanne@acme.test");
    expect(w.sent[0].decoded).toContain("Subject: vraag over Acme");
    const e = await enrollment(enr.id);
    expect(e).toMatchObject({ status: "active", nextStepNo: 2, attempts: 0, sendingAt: null, gmailThreadId: "thr-out1" });
    expect(e.lastRfcMessageId).toMatch(/^<.+>$/);
    expect(e.nextSendAt!.getTime()).toBeGreaterThan(NOW.getTime() + 2 * 864e5);
    expect((await db().select().from(messages))).toHaveLength(1);
    expect((await db().select().from(events)).map((x) => x.type)).toEqual(["sent"]);
    expect((await db().select().from(contacts).where(eq(contacts.id, contact.id)))[0].stage).toBe("contacted");
  });

  it("opvolging gaat als reply in hetzelfde gesprek, met In-Reply-To", async () => {
    const w = mockMailWorld();
    const { enr } = await setup();
    await sendDue(NOW);
    await db().update(enrollments).set({ nextSendAt: new Date(NOW.getTime() - 1000) }).where(eq(enrollments.id, enr.id));
    await sendDue(NOW);
    expect(w.sent).toHaveLength(2);
    expect(w.sent[1].threadId).toBe("thr-out1");
    expect(w.sent[1].decoded).toContain("Subject: Re: vraag over Acme");
    expect(w.sent[1].decoded).toMatch(/In-Reply-To: <.+>/);
    expect((await enrollment(enr.id)).status).toBe("finished");
  });

  it("twee runs tegelijk versturen samen precies één mail", async () => {
    const w = mockMailWorld();
    await setup();
    await Promise.all([sendDue(NOW), sendDue(NOW), sendDue(NOW)]);
    expect(w.sent).toHaveLength(1);
  });

  it("de mail-cron draait nooit twee keer tegelijk (lock)", async () => {
    let inside = 0, max = 0;
    const job = () => withLock("test", 60, async () => { inside++; max = Math.max(max, inside); await new Promise((r) => setTimeout(r, 50)); inside--; return 1; });
    const results = await Promise.all([job(), job(), job()]);
    expect(max).toBe(1);
    expect(results.filter((r) => r.ran)).toHaveLength(1);
    expect((await job()).ran).toBe(true); // na afloop weer vrij
  });

  it("verstuurd maar vastleggen mislukt: nooit opnieuw versturen", async () => {
    const w = mockMailWorld();
    const { enr } = await setup();
    const spy = vi.spyOn(await import("@/lib/services/events"), "recordEvent").mockRejectedValueOnce(new Error("db weg"));
    await sendDue(NOW);
    spy.mockRestore();
    expect(w.sent).toHaveLength(1);
    const e = await enrollment(enr.id);
    expect(e.status).toBe("sending");
    expect(e.error).toMatch(/verstuurd.*vastleggen mislukte/);
    await sendDue(new Date(NOW.getTime() + 3600_000));
    expect(w.sent).toHaveLength(1);
  });

  it("tijdelijke Gmail-fout: later opnieuw; na 3 keer failed. De rest van de rij gaat gewoon door", async () => {
    const w = mockMailWorld();
    const { enr, campaign, variant, mb } = await setup();
    const other = await makeContact({ email: "piet@ander.test" });
    const enr2 = await makeEnrollment({ contactId: other.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id, nextSendAt: new Date(NOW.getTime() - 1000) });
    w.state.sendFails.push(503);
    await sendDue(NOW);
    let e = await enrollment(enr.id);
    expect(e).toMatchObject({ status: "active", attempts: 1 });
    expect(e.nextSendAt!.getTime()).toBeGreaterThan(NOW.getTime());
    expect((await enrollment(enr2.id)).nextStepNo).toBe(2); // de ander ging wel
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      w.state.sendFails.push(503);
      await db().update(enrollments).set({ nextSendAt: new Date(NOW.getTime() - 1000) }).where(eq(enrollments.id, enr.id));
      await sendDue(NOW);
    }
    e = await enrollment(enr.id);
    expect(e).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
  });

  it("blijvende fout (400) = meteen failed, de rij loopt niet vast", async () => {
    const w = mockMailWorld();
    const { enr } = await setup();
    w.state.sendFails.push(400);
    await sendDue(NOW);
    expect((await enrollment(enr.id)).status).toBe("failed");
  });

  it("niets versturen als de inbox niet recent gelezen is", async () => {
    const w = mockMailWorld();
    const { mb } = await setup();
    await db().update(mailboxes).set({ lastSyncAt: new Date(NOW.getTime() - 3 * 3600_000) }).where(eq(mailboxes.id, mb.id));
    expect(await sendDue(NOW)).toEqual([expect.objectContaining({ skipped: expect.stringMatching(/inbox/) })]);
    expect(w.sent).toHaveLength(0);
  });

  it("gepauzeerde campagne of variant: niets", async () => {
    const w = mockMailWorld();
    const { campaign, variant } = await setup();
    await db().update(schema.campaigns).set({ status: "paused" }).where(eq(schema.campaigns.id, campaign.id));
    await sendDue(NOW);
    await db().update(schema.campaigns).set({ status: "active" }).where(eq(schema.campaigns.id, campaign.id));
    await db().update(schema.variants).set({ active: false }).where(eq(schema.variants.id, variant.id));
    await sendDue(NOW);
    expect(w.sent).toHaveLength(0);
  });

  it.each([
    ["e-mail op de lijst", { email: "sanne@acme.test" }],
    ["domein van het bedrijf", { domain: "acme.test" }],
  ])("suppressie (%s) stopt de reeks", async (_, supp) => {
    const w = mockMailWorld();
    const { enr } = await setup();
    await db().insert(suppressions).values({ ...supp, reason: "customer" });
    await sendDue(NOW);
    expect(w.sent).toHaveLength(0);
    expect((await enrollment(enr.id))).toMatchObject({ status: "stopped", error: "op suppressielijst" });
  });

  it("suppressie op het e-maildomein werkt ook als het bedrijf een ander domein heeft", async () => {
    const w = mockMailWorld();
    const { enr, company } = await setup();
    await db().update(companies).set({ domain: "acme-group.test" }).where(eq(companies.id, company.id));
    await db().insert(suppressions).values({ domain: "acme.test", reason: "customer" });
    await sendDue(NOW);
    expect(w.sent).toHaveLength(0);
    expect((await enrollment(enr.id)).status).toBe("stopped");
  });

  it("bedrijf al klant of in gesprek: geen koude mail", async () => {
    const w = mockMailWorld();
    const { company } = await setup();
    await db().update(companies).set({ stage: "won" }).where(eq(companies.id, company.id));
    await sendDue(NOW);
    expect(w.sent).toHaveLength(0);
  });

  it("buiten het venster (weekend, avond, feestdag) gebeurt niets", async () => {
    const w = mockMailWorld();
    await setup();
    for (const t of ["2027-01-02T10:00:00Z", "2026-12-30T18:00:00Z", "2027-01-01T10:00:00Z", "2026-12-31T10:00:00Z"]) {
      expect(await sendDue(new Date(t))).toEqual({ skipped: "buiten verzendvenster" });
    }
    expect(w.sent).toHaveLength(0);
  });

  it("daglimiet per mailbox", async () => {
    const w = mockMailWorld();
    const { mb, campaign, variant } = await setup();
    await db().update(mailboxes).set({ dailyLimit: 2 }).where(eq(mailboxes.id, mb.id));
    for (let i = 0; i < 3; i++) {
      const c = await makeContact();
      await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id, nextSendAt: new Date(NOW.getTime() - 1000) });
    }
    await sendDue(NOW);
    expect(w.sent).toHaveLength(2);
  });

  it("onvervulde {{variabele}}: niet versturen", async () => {
    const w = mockMailWorld();
    const { enr } = await setup({ steps: [{ stepNo: 1, delayDays: 0, channel: "email", subject: "hoi", body: "Hoi {{first_name}}, {{vibe_hook}}?" }] });
    await sendDue(NOW);
    expect(w.sent).toHaveLength(0);
    expect((await enrollment(enr.id)).status).toBe("failed");
  });

  it("ingetrokken Google-token: foutmelding op de mailbox, andere mailboxen gaan door", async () => {
    const w = mockMailWorld();
    const { mb } = await setup();
    w.state.tokenFails = true;
    const r = await sendDue(NOW);
    expect(r).toEqual([expect.objectContaining({ error: expect.stringMatching(/koppel deze mailbox opnieuw/) })]);
    expect((await db().select().from(mailboxes).where(eq(mailboxes.id, mb.id)))[0].lastError).toMatch(/opnieuw/);
  });
});

describe("syncInbox: replies en bounces", () => {
  it("reply in het gesprek: reeks stopt, collega stopt bij positief, Claude-label, Slack", async () => {
    const w = mockMailWorld();
    const { enr, contact, company, campaign, variant, mb } = await setup();
    const cto = await makeContact({ companyId: company.id, firstName: "Tim", role: "tech", email: "tim@acme.test" });
    const enrCto = await makeEnrollment({ contactId: cto.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    await sendDue(NOW);
    classify.mockResolvedValue({ label: "positive", confidence: 0.9, summary: "Wil praten", reason: "none", suggested_next_step: "Bel" });
    w.inbox.push({ id: "in1", threadId: "thr-out1", from: "Sanne <sanne@acme.test>", text: "Ja leuk, bel me!\n\nOp wo 30 dec 2026 om 10:00 schreef Tester <sales@crm.test>:\n> hoi" });
    process.env.SLACK_WEBHOOK_ACQUISITIE = "https://hooks.slack.test/x";
    const r = await syncInbox();
    delete process.env.SLACK_WEBHOOK_ACQUISITIE;
    expect(r).toEqual([expect.objectContaining({ replies: 1, errors: 0 })]);
    expect((await enrollment(enr.id)).status).toBe("replied");
    expect((await enrollment(enrCto.id)).status).toBe("stopped_colleague");
    expect((await db().select().from(contacts).where(eq(contacts.id, contact.id)))[0].stage).toBe("positive");
    expect(classify).toHaveBeenCalledWith("Ja leuk, bel me!", expect.anything());
    expect(w.slack).toHaveLength(1);
    expect(w.state.listQueries[0]).not.toMatch(/in:inbox/); // ook gearchiveerde replies
    // tweede ronde: niets dubbel
    await syncInbox();
    expect(classify).toHaveBeenCalledTimes(1);
  });

  it("afwezigheidsmelding: reeks hervat over 5 werkdagen; collega loopt door", async () => {
    const w = mockMailWorld();
    const { enr, company, campaign, variant, mb } = await setup();
    const cto = await makeContact({ companyId: company.id, role: "tech", email: "tim@acme.test" });
    const enrCto = await makeEnrollment({ contactId: cto.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id, nextSendAt: new Date(NOW.getTime() + 864e5) });
    await sendDue(NOW);
    classify.mockResolvedValue({ label: "ooo", confidence: 0.99, summary: "Afwezig", reason: "none", suggested_next_step: "-" });
    w.inbox.push({ id: "in1", threadId: "thr-out1", from: "sanne@acme.test", text: "Ik ben afwezig tot 6 januari." });
    await syncInbox();
    const e = await enrollment(enr.id);
    expect(e.status).toBe("active");
    expect(e.nextSendAt!.getTime()).toBeGreaterThan(Date.now() + 4 * 864e5);
    expect((await enrollment(enrCto.id)).status).toBe("active");
  });

  it("afwezigheidsmelding herstart nooit een reeks die al gestopt was", async () => {
    const w = mockMailWorld();
    const { enr } = await setup();
    await sendDue(NOW);
    await db().update(enrollments).set({ status: "stopped_colleague", nextSendAt: null }).where(eq(enrollments.id, enr.id));
    classify.mockResolvedValue({ label: "ooo", confidence: 0.99, summary: "Afwezig", reason: "none", suggested_next_step: "-" });
    w.inbox.push({ id: "in1", threadId: "thr-out1", from: "sanne@acme.test", text: "Out of office" });
    await syncInbox();
    expect((await enrollment(enr.id)).status).toBe("stopped_colleague");
  });

  it("Claude faalt: veilig kiezen, het hele bedrijf stopt", async () => {
    const w = mockMailWorld();
    const { enr, company, campaign, variant, mb } = await setup();
    const cto = await makeContact({ companyId: company.id, role: "tech", email: "tim@acme.test" });
    const enrCto = await makeEnrollment({ contactId: cto.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    await sendDue(NOW);
    classify.mockRejectedValue(new Error("overloaded"));
    w.inbox.push({ id: "in1", threadId: "thr-out1", from: "sanne@acme.test", text: "Hmm" });
    await syncInbox();
    expect((await enrollment(enr.id)).status).toBe("replied");
    expect((await enrollment(enrCto.id)).status).toBe("stopped_colleague");
  });

  it("reply van iemand anders op hetzelfde domein stopt het hele bedrijf", async () => {
    const w = mockMailWorld();
    const { enr } = await setup();
    await sendDue(NOW);
    classify.mockResolvedValue({ label: "not_interested", confidence: 0.8, summary: "Nee", reason: "no_need", suggested_next_step: "-" });
    w.inbox.push({ id: "in9", threadId: "ander-gesprek", from: "Ceo <ceo@acme.test>", text: "Mijn collega stuurde dit door, geen interesse." });
    await syncInbox();
    expect((await enrollment(enr.id)).status).toBe("replied");
  });

  it("mail van een onbekende (geen prospect) wordt één keer bekeken en daarna genegeerd, zonder inhoud op te slaan", async () => {
    const w = mockMailWorld();
    await setup();
    w.inbox.push({ id: "nieuwsbrief", threadId: "t", from: "news@winkel.test", text: "Sale!" });
    await syncInbox();
    await syncInbox();
    expect(w.fetch.calls.filter((c) => c.url.includes("/messages/nieuwsbrief"))).toHaveLength(1);
    expect(await db().select().from(messages)).toHaveLength(0);
  });

  it("bounce: reeks stopt en het adres komt op de suppressielijst", async () => {
    const w = mockMailWorld();
    const { enr } = await setup();
    await sendDue(NOW);
    w.inbox.push({ id: "b1", threadId: "thr-out1", from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", text: "Address not found" });
    await syncInbox();
    expect((await enrollment(enr.id))).toMatchObject({ status: "stopped", error: "bounce" });
    expect((await db().select().from(suppressions)).map((s) => [s.email, s.reason])).toEqual([["sanne@acme.test", "bounce"]]);
  });

  it("één kapot bericht: de rest wordt verwerkt, maar de mailbox telt niet als gelezen (dus geen verzending)", async () => {
    const w = mockMailWorld();
    const { mb } = await setup();
    await sendDue(NOW);
    classify.mockResolvedValue({ label: "not_interested", confidence: 0.8, summary: "Nee", reason: "none", suggested_next_step: "-" });
    w.inbox.push({ id: "kapot", threadId: "x", from: "x@y.test", text: "" }, { id: "in1", threadId: "thr-out1", from: "sanne@acme.test", text: "Nee dank je" });
    w.state.getFails.add("kapot");
    const before = (await db().select().from(mailboxes).where(eq(mailboxes.id, mb.id)))[0].lastSyncAt;
    const r = await syncInbox();
    expect(r).toEqual([expect.objectContaining({ replies: 1, errors: 1 })]);
    expect((await db().select().from(mailboxes).where(eq(mailboxes.id, mb.id)))[0].lastSyncAt).toEqual(before);
  });

  it("e-mailadres met hoofdletters wordt herkend", async () => {
    const w = mockMailWorld();
    const { contact } = await setup();
    classify.mockResolvedValue({ label: "positive", confidence: 0.8, summary: "Ja", reason: "none", suggested_next_step: "-" });
    w.inbox.push({ id: "in1", threadId: "nieuw", from: "Sanne <Sanne@ACME.test>", text: "Ja graag" });
    await syncInbox();
    expect((await db().select().from(events).where(and(eq(events.contactId, contact.id), eq(events.type, "replied"))))).toHaveLength(1);
  });
});
