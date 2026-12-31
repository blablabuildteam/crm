import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { makeCampaign, makeCompany, makeContact, makeEnrollment, makeMailbox, makeTargetGroup } from "../support/db";
import { mockFetch } from "../support/fetch";

const classify = vi.fn();
vi.mock("@/lib/ai", async (orig) => ({ ...(await orig<typeof import("@/lib/ai")>()), classifyReply: (...a: unknown[]) => classify(...a) }));

const { enrollNextBatch } = await import("@/lib/services/enroll");
const { materializeTasks, completeTask } = await import("@/lib/services/tasks");
const { stopSequence } = await import("@/lib/services/stop");
const { enrollments, targetGroupMembers, suppressions, tasks, events, companies } = schema;

async function groupWith(...cos: { id: string }[]) {
  const g = await makeTargetGroup();
  for (const c of cos) await db().insert(targetGroupMembers).values({ targetGroupId: g.id, companyId: c.id });
  return g;
}
const statusOf = async (contactId: string) => (await db().select().from(enrollments).where(eq(enrollments.contactId, contactId))).map((e) => e.status);

beforeEach(() => { classify.mockReset(); mockFetch(); });

describe("enrollNextBatch", () => {
  it("schrijft founder en CTO in, de tweede 2 werkdagen later, vanuit dezelfde mailbox", async () => {
    await makeMailbox(); await makeMailbox();
    const co = await makeCompany();
    const ceo = await makeContact({ companyId: co.id, title: "CEO", role: "founder" });
    const cto = await makeContact({ companyId: co.id, title: "CTO", role: "tech" });
    const g = await groupWith(co);
    const { campaign } = await makeCampaign({ campaign: { targetGroupId: g.id } });
    expect(await enrollNextBatch(campaign.id)).toMatchObject({ enrolled: 2 });
    const rows = await db().select().from(enrollments);
    expect(new Set(rows.map((r) => r.mailboxId)).size).toBe(1);
    const [a, b] = rows.sort((x, y) => x.nextSendAt!.getTime() - y.nextSendAt!.getTime());
    expect(b.nextSendAt!.getTime() - a.nextSendAt!.getTime()).toBeGreaterThan(864e5);
    expect([ceo.id, cto.id]).toContain(a.contactId);
  });

  it("slaat over: suppressie (ook op e-maildomein), klantbedrijf, security-bedrijf, niet-geverifieerd e-mailadres", async () => {
    await makeMailbox();
    const ok = await makeCompany({ name: "Goed BV" });
    const okC = await makeContact({ companyId: ok.id });
    const customer = await makeCompany({ stage: "won" }); await makeContact({ companyId: customer.id });
    const supp = await makeCompany({ domain: "klant.test" }); await makeContact({ companyId: supp.id, email: "jan@klant.test" });
    const viaMail = await makeCompany({ domain: "anders.test" }); await makeContact({ companyId: viaMail.id, email: "Piet@Partner.test" });
    const sec = await makeCompany({ name: "Hackers BV", enrichment: { keywords: ["penetration testing"] } }); await makeContact({ companyId: sec.id });
    const unverified = await makeCompany(); await makeContact({ companyId: unverified.id, emailStatus: "guessed" });
    await db().insert(suppressions).values([{ domain: "klant.test", reason: "customer" }, { domain: "partner.test", reason: "partner" }]);
    const g = await groupWith(ok, customer, supp, viaMail, sec, unverified);
    const { campaign } = await makeCampaign({ campaign: { targetGroupId: g.id } });
    expect(await enrollNextBatch(campaign.id)).toMatchObject({ enrolled: 1 });
    expect((await db().select().from(enrollments)).map((e) => e.contactId)).toEqual([okC.id]);
  });

  it("twee campagnes tegelijk: één persoon komt nooit in allebei", async () => {
    await makeMailbox();
    const co = await makeCompany();
    await makeContact({ companyId: co.id });
    const g = await groupWith(co);
    const a = await makeCampaign({ campaign: { targetGroupId: g.id } });
    const b = await makeCampaign({ campaign: { targetGroupId: g.id } });
    await Promise.all([enrollNextBatch(a.campaign.id), enrollNextBatch(b.campaign.id), enrollNextBatch(a.campaign.id)]);
    expect(await db().select().from(enrollments)).toHaveLength(1);
  });

  it("gepauzeerde campagne: niets, met een reden", async () => {
    const g = await groupWith(await makeCompany());
    const { campaign } = await makeCampaign({ campaign: { targetGroupId: g.id, status: "paused" } });
    expect(await enrollNextBatch(campaign.id)).toEqual({ enrolled: 0, skipped: "campagne niet actief" });
  });
});

describe("taken (LinkedIn) in de reeks", () => {
  it("LinkedIn-stap wordt een taak; afronden plant de volgende stap", async () => {
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign({ steps: [
      { stepNo: 1, delayDays: 0, channel: "linkedin_visit", body: "Profiel bekijken" },
      { stepNo: 2, delayDays: 2, channel: "email", subject: "hoi", body: "Hoi {{first_name}}?" },
    ] });
    const c = await makeContact();
    const e = await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    expect(await materializeTasks()).toMatchObject({ created: 1 });
    const [t] = await db().select().from(tasks);
    expect(t).toMatchObject({ kind: "linkedin_visit", status: "open" });
    expect(await statusOf(c.id)).toEqual(["waiting_task"]);
    await completeTask(t.id, "done");
    const [after] = await db().select().from(enrollments).where(eq(enrollments.id, e.id));
    expect(after).toMatchObject({ status: "active", nextStepNo: 2 });
  });

  it("een geannuleerde taak gaat weer open als de stap opnieuw aan de beurt is (geen vastloper)", async () => {
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign({ steps: [{ stepNo: 1, delayDays: 0, channel: "linkedin_connect", body: "Connect" }] });
    const c = await makeContact();
    const e = await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    await materializeTasks();
    await stopSequence(c.id, "replied");
    await db().update(enrollments).set({ status: "active", nextSendAt: new Date(Date.now() - 1000) }).where(eq(enrollments.id, e.id)); // bv. na afwezigheid
    await materializeTasks();
    expect((await db().select().from(tasks)).map((t) => t.status)).toEqual(["open"]);
  });

  it("gepauzeerde campagne maakt geen taken", async () => {
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign({ campaign: { status: "paused" }, steps: [{ stepNo: 1, delayDays: 0, channel: "linkedin_visit", body: "x" }] });
    const c = await makeContact();
    await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    expect(await materializeTasks()).toMatchObject({ created: 0 });
  });
});

describe("webhooks", () => {
  const post = (url: string, body: unknown, secret = "test-webhook") =>
    new Request(`https://crm.test${url}`, { method: "POST", headers: { "content-type": "application/json", "x-webhook-secret": secret }, body: JSON.stringify(body) });

  it("reply-webhook: zonder geheim 401; reeks stopt eerst; dubbele levering telt één keer", async () => {
    const { POST } = await import("@/app/api/webhooks/reply/route");
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign();
    const c = await makeContact({ email: "sanne@acme.test" });
    await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    expect((await POST(post("/api/webhooks/reply", { email: "sanne@acme.test", text: "ja" }, "fout"))).status).toBe(401);
    classify.mockResolvedValue({ label: "interested_later", confidence: 0.7, summary: "Later", reason: "timing", suggested_next_step: "-" });
    const body = { email: "Sanne@Acme.test", text: "Misschien in maart" };
    expect((await POST(post("/api/webhooks/reply", body))).status).toBe(200);
    expect((await POST(post("/api/webhooks/reply", body))).status).toBe(200);
    expect(classify).toHaveBeenCalledTimes(1);
    expect(await statusOf(c.id)).toEqual(["replied"]);
  });

  it("reply-webhook: Claude faalt → reeks staat toch al stil", async () => {
    const { POST } = await import("@/app/api/webhooks/reply/route");
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign();
    const co = await makeCompany();
    const c = await makeContact({ companyId: co.id, email: "sanne@acme.test" });
    const col = await makeContact({ companyId: co.id, role: "tech" });
    await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    await makeEnrollment({ contactId: col.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    classify.mockRejectedValue(new Error("overloaded"));
    await expect(POST(post("/api/webhooks/reply", { email: "sanne@acme.test", text: "hm" }))).rejects.toThrow();
    expect(await statusOf(c.id)).toEqual(["replied"]);
    expect(await statusOf(col.id)).toEqual(["stopped_colleague"]);
  });

  it("boeking: reeks van het hele bedrijf stopt, telt als positief voor de variant", async () => {
    const { POST } = await import("@/app/api/webhooks/booking/route");
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign();
    const co = await makeCompany();
    const c = await makeContact({ companyId: co.id, email: "sanne@acme.test" });
    const col = await makeContact({ companyId: co.id, role: "tech" });
    const e = await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    await makeEnrollment({ contactId: col.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    const res = await POST(new Request("https://crm.test/api/webhooks/booking?secret=test-webhook", { method: "POST", body: JSON.stringify({ payload: { uid: "b1", startTime: "2027-01-05T10:00:00Z", attendees: [{ email: "sanne@acme.test" }] } }) }));
    expect(res.status).toBe(200);
    expect(await statusOf(c.id)).toEqual(["replied"]);
    expect(await statusOf(col.id)).toEqual(["stopped_colleague"]);
    const [ev] = await db().select().from(events).where(eq(events.type, "meeting_booked"));
    expect(ev.enrollmentId).toBe(e.id);
    expect((await db().select().from(companies).where(eq(companies.id, co.id)))[0].stage).toBe("vibe_check");
  });
});
