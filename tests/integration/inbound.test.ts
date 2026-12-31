import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { makeCampaign, makeCompany, makeContact, makeEnrollment, makeMailbox } from "../support/db";
import { json, mockFetch, when } from "../support/fetch";

const website = (await import("@/app/api/webhooks/website/route")).POST;
const vibecheck = (await import("@/app/api/webhooks/vibecheck/route")).POST;
const scanHook = (await import("@/app/api/webhooks/scan/route")).POST;
const { startVibeCheck } = await import("@/lib/services/vibecheck");
const { companies, contacts, tasks, enrollments } = schema;

const post = (body: unknown, secret = "test-webhook", header = "x-webhook-secret") =>
  new Request("https://crm.test/api/webhooks/x", { method: "POST", headers: { "content-type": "application/json", [header]: secret }, body: JSON.stringify(body) });
const lead = (v: Record<string, unknown> = {}) => ({
  leadId: `lead-${Math.random().toString(36).slice(2)}`, kind: "prescan", name: "Sanne de Vries", email: "sanne@acme.test",
  domain: "app.acme.test", domainMatch: true, consentAt: new Date().toISOString(), consentVersion: "v1", ...v,
});
const companyByDomain = async (d: string) => (await db().select().from(companies).where(eq(companies.domain, d)))[0];

beforeEach(() => { mockFetch(); });

describe("website → CRM", () => {
  it("weigert zonder of met verkeerd geheim; accepteert ook WEBSITE_WEBHOOK_SECRET", async () => {
    expect((await website(post(lead(), "fout"))).status).toBe(401);
    process.env.WEBSITE_WEBHOOK_SECRET = "test-website";
    expect((await website(post(lead(), "test-website"))).status).toBe(200);
    delete process.env.WEBSITE_WEBHOOK_SECRET;
  });

  it("pre-scan zonder toestemming of domein wordt geweigerd", async () => {
    expect((await website(post(lead({ consentAt: null })))).status).toBe(400);
    expect((await website(post(lead({ domain: null })))).status).toBe(400);
    expect(await db().select().from(companies)).toHaveLength(0);
  });

  it("nieuwe lead: bedrijf, contact, taak en herkomst; dubbele levering doet niets extra", async () => {
    const body = lead({ attribution: { gclid: "abc", utmSource: "google", utmCampaign: "vibe", adConsent: true } });
    expect((await website(post(body))).status).toBe(200);
    expect((await website(post(body))).status).toBe(200);
    const co = await companyByDomain("acme.test");
    expect(co.websiteRequest).toMatchObject({ kind: "prescan", domainMatch: true, attribution: { gclid: "abc" } });
    expect(co.labels).toContain("bron:google-ads");
    expect(await db().select().from(tasks)).toHaveLength(1);
    expect((await db().select().from(contacts))[0]).toMatchObject({ email: "sanne@acme.test", stage: "positive" });
  });

  it("kapotte herkomstgegevens kosten nooit de lead", async () => {
    expect((await website(post(lead({ attribution: { gclid: 12, adConsent: "ja" } })))).status).toBe(200);
    expect((await companyByDomain("acme.test")).websiteRequest?.attribution).toBeNull();
  });

  it("de CRM rekent zelf na of het e-mailadres bij het domein hoort (website zegt ja, maar het is gmail)", async () => {
    await website(post(lead({ email: "sanne@gmail.com", domain: "acme.test", domainMatch: true })));
    expect((await companyByDomain("acme.test")).websiteRequest?.domainMatch).toBe(false);
  });

  it("bestaande prospect vraagt aan: koude reeks stopt voor het hele bedrijf", async () => {
    const co = await makeCompany({ domain: "acme.test" });
    const c = await makeContact({ companyId: co.id, email: "sanne@acme.test" });
    const col = await makeContact({ companyId: co.id, role: "tech" });
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign();
    await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    await makeEnrollment({ contactId: col.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    await website(post(lead({ kind: "call", domain: null, consentAt: null })));
    expect((await db().select().from(enrollments)).map((e) => e.status).sort()).toEqual(["replied", "stopped_colleague"]);
  });
});

describe("persoonlijke link (?ref=) doorgestuurd", () => {
  const call = (v: Record<string, unknown>) => lead({ kind: "call", domain: null, consentAt: null, ...v });
  async function owner() {
    const co = await makeCompany({ domain: "acme.test" });
    const c = await makeContact({ companyId: co.id, email: "sanne@acme.test", firstName: "Sanne", lastName: "de Vries", refCode: "abcd2345" });
    const mb = await makeMailbox();
    const { campaign, variant } = await makeCampaign();
    await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id });
    return { co, c };
  }
  const byEmail = async (e: string) => (await db().select().from(contacts).where(eq(contacts.email, e)))[0];

  it("collega bij hetzelfde bedrijf: eigen contact, zelfde bedrijf, reeks van de ontvanger stopt", async () => {
    const { co, c } = await owner();
    await website(post(call({ name: "Piet Jansen", email: "piet@acme.test", ref: "abcd2345" })));
    const piet = await byEmail("piet@acme.test");
    expect(piet).toMatchObject({ companyId: co.id, firstName: "Piet", stage: "positive" });
    expect((await db().select().from(enrollments).where(eq(enrollments.contactId, c.id)))[0].status).toBe("stopped_colleague");
    expect((await db().select().from(companies).where(eq(companies.id, co.id)))[0].websiteRequest).toMatchObject({ email: "piet@acme.test", ref: "abcd2345" });
  });

  it("iemand van een ander bedrijf: eigen bedrijf, de ontvanger blijft ongemoeid", async () => {
    const { c } = await owner();
    await website(post(call({ name: "Kim Bakker", email: "kim@beta.test", ref: "abcd2345" })));
    const kim = await byEmail("kim@beta.test");
    expect(kim.companyId).not.toBe(c.companyId);
    expect((await db().select().from(companies).where(eq(companies.id, kim.companyId!)))[0]).toMatchObject({ domain: "beta.test" });
    expect((await db().select().from(enrollments).where(eq(enrollments.contactId, c.id)))[0].status).toBe("active");
  });

  it("dezelfde persoon via een privéadres: koppelt aan het bestaande contact", async () => {
    const { c } = await owner();
    await website(post(call({ name: "Sanne de Vries", email: "sanne.devries@gmail.com", ref: "abcd2345" })));
    expect(await byEmail("sanne.devries@gmail.com")).toBeUndefined();
    expect((await db().select().from(contacts).where(eq(contacts.id, c.id)))[0].stage).toBe("positive");
  });

  it("privéadres met een andere naam: niet aan de ontvanger hangen", async () => {
    const { c } = await owner();
    await website(post(call({ name: "Kees Visser", email: "kees@gmail.com", ref: "abcd2345" })));
    expect(await byEmail("kees@gmail.com")).toBeTruthy();
    expect((await db().select().from(contacts).where(eq(contacts.id, c.id)))[0].stage).not.toBe("positive");
  });

  it("e-mailadres wint van ref", async () => {
    const { c } = await owner();
    const other = await makeContact({ email: "jan@gamma.test" });
    await website(post(call({ name: "Jan", email: "jan@gamma.test", ref: "abcd2345" })));
    expect((await db().select().from(contacts).where(eq(contacts.id, other.id)))[0].stage).toBe("positive");
    expect((await db().select().from(contacts).where(eq(contacts.id, c.id)))[0].stage).not.toBe("positive");
  });
});

describe("gratis scan (pre-scan) starten", () => {
  const sc = () => mockFetch(when("/api/crm/scans", () => json({ runId: `run-${Math.random().toString(36).slice(2, 8)}`, scanUrl: "https://sc.test/scans/1" })));

  it("start één keer op de toestemming; een tweede scan vraagt nieuwe toestemming", async () => {
    await website(post(lead()));
    const co = await companyByDomain("acme.test");
    const f = sc();
    const run = await startVibeCheck(co.id, { level: 1, agreementDate: "", startedBy: "tester", prescan: {} });
    const sent = f.to("/api/crm/scans")[0].body as { domain: string; consent: { text: string } };
    expect(sent).toMatchObject({ domain: "app.acme.test", level: 1, crmCompanyId: co.id });
    expect(sent.consent.text).toMatch(/e-mailadres hoort bij het domein/);
    await vibecheck(post({ runId: run.runId, domain: "app.acme.test", status: "done", grade: "C", counts: { high: 1 } }, "test-securitycheck"));
    await expect(startVibeCheck(co.id, { level: 1, agreementDate: "", startedBy: "tester", prescan: {} })).rejects.toThrow(/al een gratis scan/);
  });

  it("toestemming ouder dan 30 dagen of zonder geldige datum: niet scannen", async () => {
    await website(post(lead({ consentAt: new Date(Date.now() - 31 * 864e5).toISOString() })));
    const co = await companyByDomain("acme.test");
    await expect(startVibeCheck(co.id, { level: 1, agreementDate: "", startedBy: "tester", prescan: {} })).rejects.toThrow(/ouder dan 30 dagen/);
  });

  it("aanvrager hoort niet bij het domein: pas na handmatige bevestiging", async () => {
    await website(post(lead({ email: "sanne@gmail.com", domain: "acme.test" })));
    const co = await companyByDomain("acme.test");
    sc();
    await expect(startVibeCheck(co.id, { level: 1, agreementDate: "", startedBy: "tester", prescan: {} })).rejects.toThrow(/hoort niet bij het domein/);
    await expect(startVibeCheck(co.id, { level: 1, agreementDate: "", startedBy: "tester", prescan: { ownershipVerified: true } })).resolves.toMatchObject({ level: 1 });
  });

  it("een scan die vastloopt blokkeert na 24 uur niet meer", async () => {
    const co = await makeCompany({ stage: "vibe_check", domain: "acme.test" });
    sc();
    const run = await startVibeCheck(co.id, { level: 1, agreementDate: "2026-12-01", startedBy: "tester" });
    await expect(startVibeCheck(co.id, { level: 1, agreementDate: "2026-12-01", startedBy: "tester" })).rejects.toThrow(/loopt al/);
    await db().update(companies).set({ vibeCheckRun: { ...run, startedAt: new Date(Date.now() - 25 * 3600_000).toISOString() } }).where(eq(companies.id, co.id));
    await expect(startVibeCheck(co.id, { level: 1, agreementDate: "2026-12-01", startedBy: "tester" })).resolves.toBeTruthy();
  });

  it("volledige scan alleen na tekenen, nooit met een datum in de toekomst", async () => {
    const prospect = await makeCompany({ domain: "acme.test" });
    await expect(startVibeCheck(prospect.id, { level: 1, agreementDate: "2026-12-01", startedBy: "tester" })).rejects.toThrow(/getekende opdracht/);
    const klant = await makeCompany({ stage: "won", domain: "klant.test" });
    await expect(startVibeCheck(klant.id, { level: 1, agreementDate: "2099-01-01", startedBy: "tester" })).rejects.toThrow(/niet in de toekomst/);
  });
});

describe("Securitycheck → CRM (rapport)", () => {
  it("alleen met SECURITYCHECK_SECRET, niet met het algemene webhookgeheim", async () => {
    expect((await vibecheck(post({ runId: "r1", domain: "acme.test" }, "test-webhook"))).status).toBe(401);
  });

  it("dubbele melding maakt geen dubbele taken; een oude melding overschrijft geen nieuwer rapport", async () => {
    const co = await makeCompany({ stage: "won", domain: "acme.test" });
    const newer = { runId: "r2", domain: "acme.test", status: "done", grade: "A", finishedAt: "2026-12-20T10:00:00Z" };
    await vibecheck(post(newer, "test-securitycheck"));
    await vibecheck(post(newer, "test-securitycheck"));
    expect(await db().select().from(tasks)).toHaveLength(2); // bespreken + hertest
    await vibecheck(post({ runId: "r1", domain: "acme.test", status: "done", grade: "F", finishedAt: "2026-11-01T10:00:00Z" }, "test-securitycheck"));
    expect((await db().select().from(companies).where(eq(companies.id, co.id)))[0].vibeCheck?.grade).toBe("A");
  });
});

describe("zelfscan → CRM", () => {
  it("dezelfde scan twee keer: één taak", async () => {
    const c = await makeContact({ email: "sanne@acme.test", refCode: "ref123" });
    const body = { id: "scan-1", ref: "ref123", score: 61, findings: [{ severity: "high", title: "Open database" }], reportUrl: "javascript:alert(1)" };
    expect((await scanHook(post(body))).status).toBe(200);
    expect((await scanHook(post(body))).status).toBe(200);
    expect(await db().select().from(tasks)).toHaveLength(1);
    const [co] = await db().select().from(companies).where(eq(companies.id, c.companyId!));
    expect(co.scan?.reportUrl).toBeNull();
  });
});
