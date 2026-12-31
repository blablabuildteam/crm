import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { jar, reqHeaders, loginAs, logoutAll, run, form } from "../support/next";
import { db, schema } from "@/db";
import { createSession, readSession, safeNext, SESSION_COOKIE } from "@/lib/session";
import { cronAuthorized, webhookAuthorized } from "@/lib/auth";

describe("server actions zijn alleen ingelogd te gebruiken", () => {
  it("elke geëxporteerde action begint met requireUser()", () => {
    const src = readFileSync("src/app/(app)/actions.ts", "utf8");
    const fns = [...src.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s*(.*)/g)];
    expect(fns.length).toBeGreaterThan(30);
    for (const [, name, firstLine] of fns) expect(firstLine, name).toMatch(/await requireUser\(\)/);
  });

  it("zonder sessie: redirect naar /login en er gebeurt niets", async () => {
    logoutAll();
    const actions = await import("@/app/(app)/actions");
    const to = await run(() => actions.newVibeCheckAction(form({ domain: "slachtoffer.test", level: "2", confirm: "on", confirmActive: "on", agreementDate: "2026-12-01" })));
    expect(to).toBe("/login");
    expect(await db().select().from(schema.companies)).toEqual([]);
    expect(await run(() => actions.addSuppression(form({ value: "x@y.test" })))).toBe("/login");
    expect(await db().select().from(schema.suppressions)).toEqual([]);
  });

  it("met sessie: de action werkt", async () => {
    await loginAs();
    const actions = await import("@/app/(app)/actions");
    await run(() => actions.addSuppression(form({ value: "x@y.test", reason: "klant" })));
    expect((await db().select().from(schema.suppressions)).map((s) => s.email)).toEqual(["x@y.test"]);
  });
});

describe("sessies", () => {
  beforeEach(() => { process.env.CRM_USER = "tester"; process.env.CRM_PASSWORD = "geheim"; delete process.env.CRM_USERS; });

  it("wachtwoord wijzigen maakt bestaande sessies ongeldig", async () => {
    const { value } = await createSession("tester");
    expect(await readSession(value)).toEqual({ u: "tester" });
    process.env.CRM_PASSWORD = "nieuw";
    expect(await readSession(value)).toBeNull();
  });
  it("gebruiker verwijderd = sessie ongeldig", async () => {
    process.env.CRM_USERS = "anna:ww1";
    const { value } = await createSession("anna");
    expect(await readSession(value)).toEqual({ u: "anna" });
    process.env.CRM_USERS = "";
    expect(await readSession(value)).toBeNull();
  });
  it("zonder AUTH_SECRET kan niemand binnen, ook niet met een oude cookie; een ander geheim maakt oude cookies ongeldig", async () => {
    const { value } = await createSession("tester");
    const keep = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "";
    expect(await readSession(value)).toBeNull();
    await expect(createSession("tester")).rejects.toThrow(/AUTH_SECRET/);
    process.env.AUTH_SECRET = "een-ander-geheim-van-32-tekens-lang!";
    expect(await readSession(value)).toBeNull();
    process.env.AUTH_SECRET = keep;
  });
});

describe("safeNext (geen open redirect na inloggen)", () => {
  it.each([
    ["/companies?tier=A", "/companies?tier=A"], ["/", "/"], [null, "/"], ["//evil.test", "/"], ["/\\evil.test", "/"],
    ["https://evil.test", "/"], ["/login", "/"], ["javascript:alert(1)", "/"], ["/people/1#notes", "/people/1#notes"],
  ])("%s → %s", (input, out) => {
    expect(safeNext(input)).toBe(out);
  });
});

describe("login", () => {
  beforeEach(() => { logoutAll(); reqHeaders.clear(); reqHeaders.set("x-forwarded-for", "203.0.113.7"); reqHeaders.set("x-forwarded-proto", "https"); });

  it("goed wachtwoord → cookie + redirect naar next", async () => {
    const { login } = await import("@/app/login/actions");
    expect(await run(() => login({}, form({ user: "Tester", password: "geheim", next: "/companies" })))).toBe("/companies");
    expect(await readSession(jar.get(SESSION_COOKIE))).toEqual({ u: "tester" });
  });
  it("na 8 fouten per IP is het een kwartier dicht, ook met het goede wachtwoord", async () => {
    const { login } = await import("@/app/login/actions");
    for (let i = 0; i < 8; i++) expect((await login({}, form({ user: `x${i}`, password: "fout" }))).error).toMatch(/klopt niet/);
    const r = await login({}, form({ user: "tester", password: "geheim" }));
    expect(r.error).toMatch(/Te veel pogingen/);
    // ander IP, andere gebruiker: gewoon binnen
    reqHeaders.set("x-forwarded-for", "198.51.100.1");
    expect(await run(() => login({}, form({ user: "tester", password: "geheim" })))).toBe("/");
  });
  it("na 8 fouten op één gebruikersnaam blokkeert die naam, vanaf elk IP", async () => {
    const { login } = await import("@/app/login/actions");
    for (let i = 0; i < 8; i++) { reqHeaders.set("x-forwarded-for", `198.51.100.${i}`); await login({}, form({ user: "tester", password: "fout" })); }
    reqHeaders.set("x-forwarded-for", "192.0.2.99");
    expect((await login({}, form({ user: "tester", password: "geheim" }))).error).toMatch(/Te veel pogingen/);
  });
  it("open redirect via next wordt genegeerd", async () => {
    const { login } = await import("@/app/login/actions");
    expect(await run(() => login({}, form({ user: "tester", password: "geheim", next: "/\\evil.test" })))).toBe("/");
  });
});

describe("cron en webhooks", () => {
  const req = (h: Record<string, string>, url = "https://crm.test/api/x") => new Request(url, { headers: h });
  it("cron: juiste bearer ja; zonder CRON_SECRET nooit (ook niet 'Bearer undefined')", () => {
    expect(cronAuthorized(req({ authorization: "Bearer test-cron" }))).toBe(true);
    expect(cronAuthorized(req({ authorization: "Bearer fout" }))).toBe(false);
    const keep = process.env.CRON_SECRET; delete process.env.CRON_SECRET;
    expect(cronAuthorized(req({ authorization: "Bearer undefined" }))).toBe(false);
    process.env.CRON_SECRET = keep;
  });
  it("webhook: header of bearer; ?secret= alleen waar toegestaan", () => {
    expect(webhookAuthorized(req({ "x-webhook-secret": "test-webhook" }))).toBe(true);
    expect(webhookAuthorized(req({ authorization: "Bearer test-webhook" }))).toBe(true);
    expect(webhookAuthorized(req({}, "https://crm.test/x?secret=test-webhook"))).toBe(false);
    expect(webhookAuthorized(req({}, "https://crm.test/x?secret=test-webhook"), "WEBHOOK_SECRET", { allowQuery: true })).toBe(true);
    expect(webhookAuthorized(req({ "x-webhook-secret": "test-webhook" }), "SECURITYCHECK_SECRET")).toBe(false);
  });
});
