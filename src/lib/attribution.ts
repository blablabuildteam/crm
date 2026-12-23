import type { Attribution } from "@/db/schema";

export const clickId = (a?: Attribution | null) => a?.gclid || a?.gbraid || a?.wbraid || null;
export const fromGoogleAds = (a?: Attribution | null) => Boolean(clickId(a));

/** Eén regel voor Slack, taken en de bedrijfspagina, bv. "Google Ads · pre-scan-nl · lovable security". */
export function attributionLabel(a?: Attribution | null) {
  if (!a) return null;
  return [fromGoogleAds(a) ? "Google Ads" : a.utmSource, a.utmCampaign, a.utmTerm].filter(Boolean).join(" · ") || null;
}
