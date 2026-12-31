import { describe, expect, it } from "vitest";
import { addBusinessDays, amsterdamToIso, endOfAmsterdamDay, hasUnfilled, holidays, inSendWindow, render } from "@/lib/schedule";

const ams = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

describe("inSendWindow (Europe/Amsterdam, werkdagen 8:30–17:30)", () => {
  it.each([
    ["2026-12-30T07:31:00Z", true],   // wo 8:31 NL (winter, UTC+1)
    ["2026-12-30T07:29:00Z", false],  // wo 8:29
    ["2026-12-30T16:29:00Z", true],   // wo 17:29
    ["2026-12-30T16:30:00Z", false],  // wo 17:30
    ["2027-01-02T10:00:00Z", false],  // za
    ["2027-01-03T10:00:00Z", false],  // zo
    ["2027-07-07T06:45:00Z", true],   // zomertijd: wo 8:45 NL (UTC+2)
    ["2027-07-07T15:45:00Z", false],  // zomertijd: 17:45 NL
  ])("%s → %s", (iso, expected) => {
    expect(inSendWindow(new Date(iso))).toBe(expected);
  });
});

describe("addBusinessDays", () => {
  it("slaat het weekend over en valt binnen het venster", () => {
    for (let i = 0; i < 50; i++) {
      const next = addBusinessDays(new Date("2027-01-01T10:00:00Z"), 1); // vrijdag
      expect(ams(next)).toMatch(/^Mon/);
      expect(inSendWindow(next)).toBe(true);
    }
  });
  it("3 werkdagen na woensdag = maandag", () => {
    expect(ams(addBusinessDays(new Date("2027-02-03T09:00:00Z"), 3))).toMatch(/^Mon/);
  });
  it("feestdagen tellen niet: 1 werkdag na woensdag 30 december = maandag 4 januari", () => {
    const d = addBusinessDays(new Date("2026-12-30T09:00:00Z"), 1);
    expect(d.toISOString().slice(0, 10)).toBe("2027-01-04");
  });
  it("0 werkdagen in het weekend = maandag", () => {
    expect(ams(addBusinessDays(new Date("2027-02-06T10:00:00Z"), 0))).toMatch(/^Mon/);
  });
  it("over de overgang naar zomertijd blijft het binnen het venster", () => {
    for (let i = 0; i < 50; i++) expect(inSendWindow(addBusinessDays(new Date("2027-03-26T09:00:00Z"), 1))).toBe(true);
  });
});

describe("render", () => {
  it("vult variabelen, laat onbekende staan en ruimt lege regels op", () => {
    const out = render("Hoi {{first_name}},\n\n{{mail_finding}}\n\n\nGroet {{ onbekend }}", { first_name: "Sanne", mail_finding: "" });
    expect(out).toBe("Hoi Sanne,\n\nGroet {{ onbekend }}");
    expect(hasUnfilled(out)).toBe(true);
    expect(hasUnfilled(render("Hoi {{first_name}}", { first_name: "Sanne" }))).toBe(false);
  });
});

describe("holidays", () => {
  it("Nederlandse feestdagen 2027 (Pasen 28 maart)", () => {
    const h = holidays(2027);
    expect(h.get("2027-03-29")).toBe("Tweede Paasdag");
    expect(h.get("2027-04-27")).toBe("Koningsdag");
    expect(h.get("2027-05-06")).toBe("Hemelvaartsdag");
    expect(h.get("2027-05-17")).toBe("Tweede Pinksterdag");
    expect(h.get("2027-12-25")).toBe("Eerste Kerstdag");
  });
  it("Koningsdag op zondag schuift naar zaterdag (2025)", () => {
    expect(holidays(2025).get("2025-04-26")).toBe("Koningsdag");
  });
});

describe("Nederlandse tijd op een UTC-server", () => {
  it("einde van de dag: winter en zomer", () => {
    expect(endOfAmsterdamDay(new Date("2026-12-30T22:30:00Z")).toISOString()).toBe("2026-12-30T22:59:59.999Z");
    expect(endOfAmsterdamDay(new Date("2026-12-30T23:30:00Z")).toISOString()).toBe("2026-12-31T22:59:59.999Z"); // al 31 dec in NL
    expect(endOfAmsterdamDay(new Date("2027-07-01T10:00:00Z")).toISOString()).toBe("2027-07-01T21:59:59.999Z");
  });
  it("formuliertijd is Nederlandse tijd", () => {
    expect(amsterdamToIso("2027-01-05T14:00")).toBe("2027-01-05T13:00:00.000Z");
    expect(amsterdamToIso("2027-07-05T14:00")).toBe("2027-07-05T12:00:00.000Z");
    expect(amsterdamToIso("onzin")).toBeNull();
  });
});
