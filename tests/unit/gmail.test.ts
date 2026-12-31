import { describe, expect, it } from "vitest";
import { buildRaw, header, plainText, stripQuoted, type GmailMessage } from "@/lib/gmail";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

describe("buildRaw", () => {
  it("platte tekst, UTF-8 onderwerp en threading-headers", () => {
    const { raw, messageId } = buildRaw({ from: "sales@crm.test", fromName: "Tester", to: "a@b.test", subject: "vraag over Café", body: "Hoi\nlijn 2", inReplyTo: "<x@y>" });
    const msg = Buffer.from(raw, "base64url").toString("utf8");
    expect(messageId).toMatch(/^<[0-9a-f]{24}@crm\.test>$/);
    expect(msg).toContain("Subject: =?UTF-8?B?");
    expect(msg).toContain("In-Reply-To: <x@y>\r\nReferences: <x@y>");
    expect(msg).toContain("Content-Type: text/plain; charset=UTF-8");
    const body = msg.split("\r\n\r\n")[1].replace(/\r\n/g, "");
    expect(Buffer.from(body, "base64").toString("utf8")).toBe("Hoi\r\nlijn 2");
  });
});

describe("plainText / header", () => {
  it("pakt text/plain uit multipart, anders gestripte HTML", () => {
    const m: GmailMessage = { id: "1", threadId: "t", payload: { mimeType: "multipart/alternative", headers: [{ name: "From", value: "Sanne <s@acme.test>" }], parts: [
      { mimeType: "text/html", body: { data: b64("<p>html</p>") } }, { mimeType: "text/plain", body: { data: b64("tekst") } }] } };
    expect(plainText(m)).toBe("tekst");
    expect(header(m, "from")).toBe("Sanne <s@acme.test>");
    const h: GmailMessage = { id: "2", threadId: "t", payload: { mimeType: "text/html", body: { data: b64("Ja<br>graag &amp; snel</p>") } } };
    expect(plainText(h)).toBe("Ja\ngraag & snel");
  });
});

describe("stripQuoted", () => {
  it.each([
    ["Ja graag!\n\nOp di 30 dec 2026 om 10:00 schreef Tester <sales@crm.test>:\n> Hoi", "Ja graag!"],
    ["Sure\nOn Tue, Dec 30, 2026 at 10:00 AM Tester wrote:\n> hi", "Sure"],
    ["Nee dank je\n-----Original Message-----\nFrom: x", "Nee dank je"],
    ["Prima\n\nVan: Tester\nVerzonden: ...", "Prima"],
    ["Van: begint hier\nmaar dat is de tekst", "Van: begint hier\nmaar dat is de tekst"],
    ["Goed idee\n\nOp 30 dec. 2026, om 10:00 heeft Tester <sales@crm.test> het volgende geschreven:\n\nHoi", "Goed idee"],
    ["Prima\n\nOp wo 30 dec 2026 om 10:00 schreef Tester <\nsales@crm.test>:\n\nHoi", "Prima"],
    ["Klinkt goed\n________________________________\nVan: Tester", "Klinkt goed"],
    ["Op zich interessant, stuur maar.", "Op zich interessant, stuur maar."],
  ])("%j", (input, out) => {
    expect(stripQuoted(input)).toBe(out);
  });
});
