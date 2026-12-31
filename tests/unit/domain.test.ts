import { describe, expect, it } from "vitest";
import { emailMatchesDomain, isFreeMail, normDomain, normEmail, safeUrl } from "@/lib/domain";

describe("normDomain", () => {
  it.each([
    ["https://www.Acme.test/pad?x=1", "acme.test"],
    ["acme.test.", "acme.test"],
    ["sanne@Acme.test", "acme.test"],
    ["app.acme.test:8443", "app.acme.test"],
    ["geen domein", null],
    ["", null],
    [null, null],
  ])("%j → %j", (input, out) => expect(normDomain(input)).toBe(out));
});

describe("normEmail", () => {
  it("lowercase en trim; ongeldig → null", () => {
    expect(normEmail("  Sanne@Acme.Test ")).toBe("sanne@acme.test");
    expect(normEmail("geen-mail")).toBeNull();
  });
});

describe("emailMatchesDomain", () => {
  it.each([
    ["jan@acme.test", "acme.test", true],
    ["jan@mail.acme.test", "acme.test", true],
    ["jan@acme.test", "app.acme.test", true],      // app op een subdomein van het bedrijf
    ["jan@acme.test", "https://www.acme.test/", true],
    ["jan@notacme.test", "acme.test", false],
    ["jan@acme.test", "acme.test.evil.test", false],
    ["jan@gmail.com", "gmail.com", false],          // gratis mail hoort nergens bij
    ["jan@acme.test", null, false],
  ])("%s ↔ %s = %s", (email, domain, ok) => expect(emailMatchesDomain(email, domain)).toBe(ok));
});

describe("isFreeMail / safeUrl", () => {
  it("herkent gratis mail", () => {
    expect(isFreeMail("x@Gmail.com")).toBe(true);
    expect(isFreeMail("x@acme.test")).toBe(false);
  });
  it("alleen http(s)-links", () => {
    expect(safeUrl("https://acme.test/r")).toBe("https://acme.test/r");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,x")).toBeNull();
    expect(safeUrl("niet een url")).toBeNull();
  });
});
