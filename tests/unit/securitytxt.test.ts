import { describe, expect, it } from "vitest";
import { checkSecurityTxt, parseSecurityTxt } from "@/lib/securitytxt";
import { mockFetch, when } from "../support/fetch";

const future = new Date(Date.now() + 200 * 864e5).toISOString();

describe("parseSecurityTxt", () => {
  it("geldig bestand", () => {
    const r = parseSecurityTxt(`# comment\nContact: mailto:security@acme.test\nContact: https://acme.test/meld\nExpires: ${future}\nPreferred-Languages: nl, en\nPolicy: https://acme.test/policy`, "https://acme.test/.well-known/security.txt");
    expect(r).toMatchObject({ status: "ok", contact: ["mailto:security@acme.test", "https://acme.test/meld"], languages: "nl, en", finding: null, issues: [] });
  });
  it("PGP-ondertekend bestand", () => {
    const r = parseSecurityTxt(`-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\nContact: mailto:s@acme.test\nExpires: ${future}\n-----BEGIN PGP SIGNATURE-----\nabc\n-----END PGP SIGNATURE-----`, null);
    expect(r.status).toBe("ok");
    expect(r.contact).toEqual(["mailto:s@acme.test"]);
  });
  it("verlopen", () => {
    const r = parseSecurityTxt("Contact: mailto:s@acme.test\nExpires: 2024-01-01T00:00:00Z", null);
    expect(r.status).toBe("verlopen");
    expect(r.finding).toMatch(/^jullie security\.txt is verlopen sinds/);
  });
  it("zonder contact = ongeldig", () => {
    const r = parseSecurityTxt(`Expires: ${future}`, null);
    expect(r.status).toBe("ongeldig");
    expect(r.finding).toMatch(/contactadres/);
  });
  it("zonder Expires = ongeldig (RFC 9116: verplicht)", () => {
    const r = parseSecurityTxt("Contact: mailto:s@acme.test", null);
    expect(r.status).toBe("ongeldig");
    expect(r.finding).toMatch(/Expires/);
  });
});

describe("checkSecurityTxt: alleen het publieke bestand, niets anders", () => {
  it("vindt /.well-known/security.txt", async () => {
    const f = mockFetch(when("/.well-known/security.txt", () => new Response(`Contact: mailto:s@acme.test\nExpires: ${future}`, { headers: { "content-type": "text/plain" } })));
    const r = await checkSecurityTxt("https://www.Acme.test/pad");
    expect(r.status).toBe("ok");
    expect(f.calls.map((c) => c.url)).toEqual(["https://acme.test/.well-known/security.txt"]);
  });
  it("SPA die HTML teruggeeft telt als ontbrekend", async () => {
    mockFetch(() => new Response("<!doctype html><html>app</html>", { headers: { "content-type": "text/html" } }));
    expect((await checkSecurityTxt("acme.test")).status).toBe("ontbreekt");
  });
  it("404 op beide plekken = ontbreekt", async () => {
    const f = mockFetch(() => new Response("nope", { status: 404 }));
    expect((await checkSecurityTxt("acme.test")).status).toBe("ontbreekt");
    expect(f.calls.map((c) => new URL(c.url).pathname)).toEqual(["/.well-known/security.txt", "/security.txt"]);
  });
  it("geblokkeerd (403) of serverfout = onbekend, nooit 'ontbreekt'", async () => {
    mockFetch(when("/.well-known/", () => new Response("forbidden", { status: 403 })), () => new Response("nope", { status: 404 }));
    expect((await checkSecurityTxt("acme.test")).status).toBe("onbekend");
    mockFetch(() => new Response("oops", { status: 503 }));
    expect((await checkSecurityTxt("acme.test")).finding).toBeNull();
  });
  it("geen verbinding = onbekend (dan zeggen we er niets over)", async () => {
    mockFetch(() => { throw new TypeError("fetch failed"); });
    const r = await checkSecurityTxt("acme.test");
    expect(r.status).toBe("onbekend");
    expect(r.finding).toBeNull();
  });
});
