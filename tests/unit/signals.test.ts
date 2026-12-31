import { describe, expect, it } from "vitest";
import { autoLabels, factsFromFilters, mergeLabels, scoreCompany } from "@/lib/signals";
import type { schema } from "@/db";

type Company = typeof schema.companies.$inferSelect;
const co = (v: Partial<Company> = {}): Company => ({
  id: "c", apolloOrgId: null, name: "Acme", domain: "acme.nl", industry: null, employeeCount: null, country: null, city: null, linkedinUrl: null,
  enrichment: null, currentSolution: null, trigger: null, triggerType: null, triggerUrl: null, aiResearch: null, notes: null, stage: "sourced",
  ownerEmail: null, tier: null, tierManual: false, tierReasons: null, labels: [], mailCheck: null, securityTxt: null, websiteRequest: null,
  scan: null, scanAt: null, vibeCheck: null, vibeCheckAt: null, vibeCheckRun: null, createdAt: new Date(), updatedAt: new Date(), ...v,
} as Company);

describe("autoLabels", () => {
  it("leidt stack, sector, omvang, trigger en security.txt af", () => {
    const labels = autoLabels(co({
      employeeCount: 40, industry: "Financial Services", triggerType: "media",
      enrichment: { tech: ["Vercel", "Stripe"], keywords: ["SaaS"] },
      securityTxt: { status: "ontbreekt" } as Company["securityTxt"],
    }));
    expect(labels).toEqual(expect.arrayContaining(["stack:vercel", "stack:stripe", "sector:fintech", "sector:saas", "size:10-50", "trigger:media", "securitytxt:ontbreekt"]));
  });
  it("feiten uit het doelgroepfilter tellen als er geen exacte data is", () => {
    expect(autoLabels(co({ enrichment: { stackFilter: true, fundingWithinMonths: 12 } }))).toEqual(expect.arrayContaining(["stack:modern", "funding:<12m"]));
  });
  it("onbekende checks geven geen label", () => {
    expect(autoLabels(co({ securityTxt: { status: "onbekend" } as Company["securityTxt"], mailCheck: { verdict: "onbekend" } as Company["mailCheck"] }))).toEqual([]);
  });
});

describe("scoreCompany", () => {
  it("A: juiste omvang + moderne stack + trigger", () => {
    expect(scoreCompany(co({ employeeCount: 50, trigger: "Te gast in Dutch Dragons" }), ["stack:vercel"]).tier).toBe("A");
  });
  it("B: alleen omvang uit filter + stack uit filter", () => {
    const r = scoreCompany(co({ enrichment: { sizeRange: "11-200" } }), ["stack:modern"]);
    expect(r).toMatchObject({ tier: "B", score: 4 });
    expect(r.reasons.join(" ")).toMatch(/omvang/);
  });
  it("een filter dat ook eenmanszaken toelaat (2-200) zegt niets over de omvang", () => {
    expect(scoreCompany(co({ enrichment: { sizeRange: "2-200" } }), []).score).toBe(0);
    expect(scoreCompany(co({ enrichment: { sizeRange: "201-500" } }), []).score).toBe(1);
  });
  it("C: niets bekend", () => {
    expect(scoreCompany(co(), []).tier).toBe("C");
  });
  it("ontbrekende security.txt en spoofbaar domein tellen elk één punt", () => {
    expect(scoreCompany(co(), ["securitytxt:ontbreekt", "mail:spoofbaar"]).score).toBe(2);
  });
});

describe("mergeLabels", () => {
  it("vervangt automatische labels en houdt eigen labels", () => {
    expect(mergeLabels(["stack:react", "warm", "groep:sweetspot"], ["stack:vercel"])).toEqual(["groep:sweetspot", "stack:vercel", "warm"]);
  });
});

describe("factsFromFilters", () => {
  it("omvang, stack en funding uit Apollo-filters", () => {
    const f = factsFromFilters({
      organization_num_employees_ranges: ["11,50", "51,200"], currently_using_any_of_technology_uids: ["vercel"],
      latest_funding_date_range: { min: new Date(Date.now() - 180 * 864e5).toISOString() },
    });
    expect(f).toMatchObject({ sizeRange: "11-200", stackFilter: true });
    expect(f.fundingWithinMonths).toBeGreaterThanOrEqual(5);
    expect(f.fundingWithinMonths).toBeLessThanOrEqual(7);
  });
  it("leeg filter → geen feiten", () => {
    expect(factsFromFilters({})).toEqual({});
  });
});
