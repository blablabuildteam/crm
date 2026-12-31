import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { makeCampaign, makeContact, makeEnrollment, makeMailbox } from "../support/db";
import { mockFetch } from "../support/fetch";

const learn = vi.fn();
vi.mock("@/lib/ai", async (orig) => ({ ...(await orig<typeof import("@/lib/ai")>()), learnFromResults: (...a: unknown[]) => learn(...a) }));
const mod = await import("@/lib/services/learn");
const { runGuardrails, weeklyLearningIfDue } = mod;
const { variants, mailboxes, events } = schema;

async function sends(n: number, opts: { unsub?: number; bounce?: number; at?: Date }) {
  const mb = await makeMailbox();
  const { campaign, variant } = await makeCampaign();
  const at = opts.at ?? new Date();
  for (let i = 0; i < n; i++) {
    const c = await makeContact();
    const e = await makeEnrollment({ contactId: c.id, campaignId: campaign.id, variantId: variant.id, mailboxId: mb.id, status: "finished" });
    await db().insert(events).values({ contactId: c.id, enrollmentId: e.id, type: "sent", source: "gmail", occurredAt: at });
    if (i < (opts.unsub ?? 0)) await db().insert(events).values({ contactId: c.id, enrollmentId: e.id, type: "unsubscribed", source: "gmail", occurredAt: at });
    if (i < (opts.bounce ?? 0)) await db().insert(events).values({ contactId: c.id, enrollmentId: e.id, type: "bounced", source: "gmail", occurredAt: at });
  }
  return { mb, variant };
}

describe("vangrails", () => {
  it("variant met te veel afmeldingen gaat op pauze", async () => {
    mockFetch();
    const { variant } = await sends(40, { unsub: 2 });
    expect(await runGuardrails()).toHaveLength(1);
    expect((await db().select().from(variants).where(eq(variants.id, variant.id)))[0].active).toBe(false);
  });

  it("mailbox met > 4% bounces gaat op pauze", async () => {
    mockFetch();
    const { mb } = await sends(40, { bounce: 3 });
    await runGuardrails();
    expect((await db().select().from(mailboxes).where(eq(mailboxes.id, mb.id)))[0].active).toBe(false);
  });

  it("weer aangezet na een fix: oude afmeldingen tellen niet meer mee", async () => {
    mockFetch();
    const { variant } = await sends(40, { unsub: 5, at: new Date(Date.now() - 3 * 864e5) });
    await db().update(variants).set({ activatedAt: new Date(Date.now() - 864e5) }).where(eq(variants.id, variant.id));
    expect(await runGuardrails()).toEqual([]);
  });

  it("afmelding uit een eerdere campagne telt niet voor de nieuwe variant", async () => {
    mockFetch();
    const mb = await makeMailbox();
    const old = await makeCampaign();
    const now = await makeCampaign();
    for (let i = 0; i < 40; i++) {
      const c = await makeContact();
      const e1 = await makeEnrollment({ contactId: c.id, campaignId: old.campaign.id, variantId: old.variant.id, mailboxId: mb.id, status: "finished" });
      await db().insert(events).values({ contactId: c.id, enrollmentId: e1.id, type: "unsubscribed", source: "gmail" });
      await db().update(variants).set({ active: false }).where(eq(variants.id, old.variant.id));
      const e2 = await makeEnrollment({ contactId: c.id, campaignId: now.campaign.id, variantId: now.variant.id, mailboxId: mb.id, status: "finished" });
      await db().insert(events).values({ contactId: c.id, enrollmentId: e2.id, type: "sent", source: "gmail" });
    }
    expect(await runGuardrails()).toEqual([]);
  });
});

describe("wekelijks leerrapport", () => {
  it("faalt Claude, dan niet bij elke cron-run opnieuw proberen", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-04T10:00:00Z"), toFake: ["Date"] }); // maandag
    mockFetch();
    await sends(60, { at: new Date("2027-01-01T10:00:00Z") });
    learn.mockRejectedValue(new Error("overloaded"));
    await expect(weeklyLearningIfDue()).rejects.toThrow("overloaded");
    expect(await weeklyLearningIfDue()).toEqual({ skipped: "vorige poging minder dan 6 uur geleden" });
    expect(learn).toHaveBeenCalledTimes(1);
  });
});
