import { attributionLabel } from "@/lib/attribution";
import type { WebsiteRequest } from "@/db/schema";
import { STAGE_LABEL } from "@/components/ui";

export const EVENT_LABEL: Record<string, [string, string]> = {
  website_request: ["Aanvraag via de website", "📥"], vibe_check_started: ["Scan gestart", "🛡️"], vibe_check_report: ["Scanrapport binnen", "📄"],
  replied: ["Reply", "💬"], positive_reply: ["Positieve reply", "🔥"], negative_reply: ["Geen interesse", "👋"], ooo: ["Afwezig", "🏖️"], meeting_booked: ["Meeting geboekt", "📅"],
  delivered: ["Mail afgeleverd", "✉️"], opened: ["Mail geopend", "👀"], clicked: ["Klik", "👆"], scan_completed: ["Zelfscan gedaan", "🔎"],
  linkedin_visit: ["LinkedIn-profiel bekeken", "👤"], linkedin_request: ["LinkedIn-verzoek gestuurd", "🤝"], linkedin_message: ["LinkedIn-bericht gestuurd", "💬"],
  linkedin_reply: ["LinkedIn-reply", "💬"], linkedin_connected: ["LinkedIn-connectie", "🤝"], sent: ["Mail verstuurd", "✉️"], unsubscribed: ["Afgemeld", "✋"],
  spam_complaint: ["Spamklacht", "⚠️"], bounced: ["Bounce", "⚠️"], note: ["Notitie", "📝"], stage_change: ["Fase gewijzigd", "↗️"],
};

export const eventLabel = (type: string): [string, string] => EVENT_LABEL[type] ?? [type.replace(/_/g, " "), "•"];

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** De regel onder een gebeurtenis: wat is er precies gebeurd? */
export function eventDetail(type: string, payload: Record<string, unknown> | null) {
  const p = payload ?? {};
  if (type === "website_request") {
    const r = p as unknown as WebsiteRequest;
    return [r.kind === "prescan" ? `Pre-scan${r.domain ? ` voor ${r.domain}` : ""}` : "Verkenningsgesprek", attributionLabel(r.attribution), text(r.message)].filter(Boolean).join(" · ");
  }
  if (type === "vibe_check_started") return [text(p.domain), p.level ? `niveau ${p.level}` : null, text(p.startedBy) && `door ${p.startedBy}`].filter(Boolean).join(" · ") || null;
  if (type === "vibe_check_report") return [text(p.grade) && `Cijfer ${p.grade}`, text(p.headline)].filter(Boolean).join(" · ") || null;
  if (type === "stage_change") return [STAGE_LABEL[String(p.stage)] ?? null, text(p.by) && `door ${p.by}`].filter(Boolean).join(" · ") || null;
  if (type === "meeting_booked" && text(p.startsAt) && !Number.isNaN(Date.parse(String(p.startsAt)))) {
    return new Date(String(p.startsAt)).toLocaleString("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" });
  }
  return text(p.subject) ?? text(p.text)?.slice(0, 800) ?? text(p.error);
}
