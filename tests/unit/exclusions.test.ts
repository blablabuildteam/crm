import { describe, expect, it } from "vitest";
import { exclusionReason } from "@/lib/exclusions";

describe("exclusionReason: security-bedrijven benaderen we nooit", () => {
  it.each([
    [{ name: "Hadrian", short_description: "Automated penetration testing and attack surface management" }],
    [{ name: "Secura", industry: "computer & network security" }],
    [{ name: "X", keywords: ["bug bounty", "saas"] }],
    [{ name: "Y", short_description: "We do PEN TEST work for banks" }],
    [{ name: "Z", keywords: ["DevSecOps"] }],
    [{ name: "Q", short_description: "Managed security services and incident response" }],
    [{ name: "R", keywords: ["cybersecurity"] }],
    [{ name: "S", keywords: ["pentesting"] }],
    [{ name: "T", short_description: "Red teaming for enterprises" }],
  ])("sluit uit: %j", (org) => {
    expect(exclusionReason(org)).toMatch(/^security-bedrijf \(/);
  });

  it.each([
    [{ name: "Siemens", industry: "industrial automation" }],
    [{ name: "Acme SaaS", keywords: ["saas", "security of your data matters"] }],
    [{ name: "Mollie", industry: "financial services", keywords: ["payments", "fintech"] }],
    [{ name: "Bol", short_description: null, keywords: null }],
    [{}],
    [{ name: "Studio", short_description: "A tailored team for your next product" }],
    [{ name: "Beta", short_description: "Open testing of new features with real users" }],
  ])("laat door: %j", (org) => {
    expect(exclusionReason(org)).toBeNull();
  });
});
