import { describe, expect, it } from "vitest";
import { lintDraft } from "@/lib/playbook";
import { pickVariant } from "@/lib/variants";
import { buildVars, scanLink, usedVars, VARS } from "@/lib/vars";
import { wilson } from "@/lib/insights";
import { zScore } from "@/lib/stats";
import { decrypt, encrypt } from "@/lib/crypto";
import { safeEqual } from "@/lib/secrets";
import { checkCredentials, createSession, readSession } from "@/lib/session";
import { parseList } from "@/lib/services/sourcing";
import { STARTER_VARIANTS } from "@/lib/starter";

describe("lintDraft", () => {
  it("korte, persoonlijke mail met een vraag is schoon", () => {
    expect(lintDraft("Hoi {{first_name}}, zag dat jullie op Supabase draaien. Mag ik je laten zien wat ik vond?", { template: true }).issues).toEqual([]);
  });
  it("vangt clichés, zelfintroductie, te veel links en uitroeptekens", () => {
    const texts = lintDraft("Mijn naam is Tester! I came across your profile. https://a.test https://b.test").issues.map((i) => i.text).join(" | ");
    expect(texts).toMatch(/voor/);
    expect(texts).toMatch(/cliché/);
    expect(texts).toMatch(/2 links/);
    expect(texts).toMatch(/Uitroepteken/);
  });
  it("te lang = error", () => {
    expect(lintDraft(Array(95).fill("woord").join(" ") + "?").issues[0].level).toBe("error");
  });
});

describe("startvarianten", () => {
  it("elke tekst is lint-schoon en gebruikt alleen bestaande variabelen", () => {
    for (const v of STARTER_VARIANTS) {
      for (const s of v.steps) {
        expect(lintDraft(s.body, { template: true }).issues, `${v.key} ${s.channel}`).toEqual([]);
        for (const name of usedVars(s.body, v.subject)) expect(Object.keys(VARS), `${v.key}: {{${name}}}`).toContain(name);
      }
    }
  });
});

describe("pickVariant", () => {
  it("even: kiest de variant met de minste verzonden mails", () => {
    expect(pickVariant([{ id: "a", sent: 10, positives: 0 }, { id: "b", sent: 3, positives: 0 }], "even")).toBe("b");
  });
  it("thompson: een duidelijke winnaar krijgt het meeste volume", () => {
    const stats = [{ id: "a", sent: 200, positives: 30 }, { id: "b", sent: 200, positives: 4 }];
    const picks = Array.from({ length: 500 }, () => pickVariant(stats, "thompson"));
    expect(picks.filter((p) => p === "a").length).toBeGreaterThan(450);
  });
  it("zonder varianten een duidelijke fout", () => {
    expect(() => pickVariant([])).toThrow(/Geen actieve varianten/);
  });
});

describe("vars", () => {
  it("scan_link bevat de persoonlijke ref", () => {
    expect(scanLink("abc23456")).toBe("https://www.blablabuild.com/vibe-check?ref=abc23456");
    expect(scanLink(null)).toBeNull();
  });
  it("buildVars: hook van het contact gaat voor de snapshot; www. weg uit domein", () => {
    const v = buildVars({ firstName: "Sanne", hook: "Eigen hook", refCode: null } as never, { name: "Acme", domain: "www.acme.test" } as never, "oude hook");
    expect(v).toMatchObject({ first_name: "Sanne", vibe_hook: "Eigen hook", domain: "acme.test", company: "Acme" });
  });
});

describe("statistiek", () => {
  it("wilson-interval bevat de puntschatting", () => {
    const [lo, hi] = wilson(10, 100);
    expect(lo).toBeLessThan(0.1);
    expect(hi).toBeGreaterThan(0.1);
  });
  it("zScore: gelijke ratio's = 0, groot verschil = significant", () => {
    expect(zScore(10, 100, 10, 100)).toBeCloseTo(0);
    expect(zScore(80, 400, 20, 400)).toBeLessThan(-1.96);
    expect(zScore(1, 0, 1, 10)).toBeNull();
  });
});

describe("crypto, secrets en sessies", () => {
  it("encrypt/decrypt rond, en elke versleuteling is anders", () => {
    const a = encrypt("refresh"), b = encrypt("refresh");
    expect(a).not.toBe(b);
    expect(decrypt(a)).toBe("refresh");
  });
  it("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("", "")).toBe(false);
    expect(safeEqual(null, "x")).toBe(false);
  });
  it("sessie: geldig, gemanipuleerd en kapot", async () => {
    const { value } = await createSession("tester");
    expect(await readSession(value)).toEqual({ u: "tester" });
    const [p, s] = value.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "admin", exp: 9e9 })).toString("base64url");
    expect(await readSession(`${forged}.${s}`)).toBeNull();
    expect(await readSession(`${p}.${s.slice(0, -2)}xx`)).toBeNull();
    expect(await readSession("rommel")).toBeNull();
  });
  it("checkCredentials: CRM_USER en CRM_USERS, gebruikersnaam hoofdletterongevoelig", () => {
    expect(checkCredentials("Tester", "geheim")).toBe(true);
    expect(checkCredentials("tester", "fout")).toBe(false);
    process.env.CRM_USERS = "anna:ww1,joost:ww:met:dubbelepunt";
    expect(checkCredentials("anna", "ww1")).toBe(true);
    expect(checkCredentials("joost", "ww:met:dubbelepunt")).toBe(true);
    delete process.env.CRM_USERS;
  });
});

describe("parseList (lijst-doelgroep)", () => {
  it("bedrijf ; haakje ; url, ook met tab of |, en slaat lege regels over", () => {
    const items = parseList("Mollie; te gast in #12; https://podcast.test/12\n\nacme.test\tLaunch in mei\nPicnic | Dutch Dragons #3");
    expect(items).toEqual([
      expect.objectContaining({ q: "Mollie", hook: "te gast in #12", url: "https://podcast.test/12", status: "open" }),
      expect.objectContaining({ q: "acme.test", hook: "Launch in mei", status: "open" }),
      expect.objectContaining({ q: "Picnic", hook: "Dutch Dragons #3", status: "open" }),
    ]);
  });
});
