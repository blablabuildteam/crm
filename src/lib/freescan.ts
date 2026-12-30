import type { schema } from "@/db";
import { scannedAfter } from "@/lib/requests";

type Company = typeof schema.companies.$inferSelect;
export type Meeting = { at: Date; startsAt: Date | null };

export const AGENDA_URL = "https://calendly.com/team-blablabuild/30min";

/** De gratis scan van aanvraag tot opdracht. Elke fase heeft precies één volgende stap. */
export type FreeScanPhase = "start" | "running" | "discuss" | "planned" | "decide" | "proposal" | "won" | "closed";

export const PHASE: Record<FreeScanPhase, { label: string; tone: "neutral" | "good" | "warn" | "bad" | "accent"; next: string }> = {
  start: { label: "Te starten", tone: "warn", next: "Start de scan" },
  running: { label: "Scan loopt", tone: "neutral", next: "De uitslag komt vanzelf binnen" },
  discuss: { label: "Uitslag bespreken", tone: "accent", next: "Lees de uitslag en plan 30 minuten" },
  planned: { label: "Gesprek gepland", tone: "accent", next: "Bereid het gesprek voor" },
  decide: { label: "Doorpakken", tone: "accent", next: "Stuur een voorstel, of sluit af" },
  proposal: { label: "Voorstel ligt er", tone: "accent", next: "Volg het voorstel op" },
  won: { label: "Opdracht", tone: "good", next: "Klant geworden" },
  closed: { label: "Afgesloten", tone: "neutral", next: "Niets meer te doen" },
};

export function freeScanPhase(co: Company, meetings: Meeting[], now = new Date()): FreeScanPhase | null {
  const r = co.websiteRequest;
  if (r?.kind !== "prescan") return null;
  if (co.stage === "won" || co.vibeCheckRun?.kind === "full" || (co.vibeCheck?.kind === "full" && scannedAfter(co, r))) return "won";
  if (co.stage === "lost" || co.stage === "do_not_contact") return "closed";
  if (co.vibeCheckRun) return "running";
  // Zonder uitslag valt er niets te bespreken, ook als het gesprek al in de agenda staat.
  if (!scannedAfter(co, r)) return "start";
  if (co.stage === "proposal") return "proposal";
  const since = meetings.filter((m) => m.at >= new Date(r.at));
  if (!since.length) return "discuss";
  return since.some((m) => m.startsAt && m.startsAt > now) ? "planned" : "decide";
}

/** Payload van een meeting_booked-event → wanneer is het gesprek? */
export const toMeeting = (ev: { occurredAt: Date; payload: unknown }): Meeting => {
  const s = (ev.payload as { startsAt?: unknown } | null)?.startsAt;
  const d = typeof s === "string" ? new Date(s) : null;
  return { at: ev.occurredAt, startsAt: d && !Number.isNaN(d.getTime()) ? d : null };
};

/**
 * Mail om de uitslag te bespreken. Vondsten staan er bewust niet in: die laten we zien in het gesprek,
 * en een lek hoort niet in een mailbox. Ook geen uitslag mooier of enger maken dan hij is.
 */
export function resultMail(co: Company) {
  const r = co.websiteRequest!;
  const c = co.vibeCheck?.counts ?? {};
  const serious = (c.critical ?? 0) + (c.high ?? 0);
  const minor = (c.medium ?? 0) + (c.low ?? 0);
  const result = serious
    ? `We hebben ${r.domain} van buitenaf bekeken en vonden ${serious === 1 ? "een punt dat" : `${serious} punten die`} aandacht ${serious === 1 ? "vraagt" : "vragen"}. Dat laat ik je liever zien dan dat ik het in een mail zet.`
    : minor
      ? `We hebben ${r.domain} van buitenaf bekeken. We zagen geen ernstige lekken, wel ${minor === 1 ? "een punt dat" : `${minor} punten die`} beter ${minor === 1 ? "kan" : "kunnen"}.`
      : `We hebben ${r.domain} van buitenaf bekeken en zagen niets openstaan. Goed nieuws, al zegt dat nog niets over wat er achter de inlog gebeurt.`;
  return {
    to: r.email,
    subject: `De uitslag van je gratis scan: ${r.domain}`,
    body: [`Hoi ${r.name.trim().split(/\s+/)[0]},`, "", result, "", "Zullen we er samen 30 minuten doorheen lopen? Dan weet je wat het betekent en wat eerst moet.", "", `Kies hier een moment: ${AGENDA_URL}`, "", "Groet,"].join("\n"),
  };
}

export const mailto = (m: { to: string; subject: string; body: string }) =>
  `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
