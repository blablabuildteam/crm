import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { safeEqual } from "@/lib/secrets";

/**
 * Elke server action begint hiermee. Server actions zijn gewone POST-endpoints: de proxy alleen is niet genoeg
 * (een action kan ook via /login worden aangeroepen, en die route laat de proxy door).
 */
export async function requireUser(): Promise<string> {
  const s = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!s) redirect("/login");
  return s.u;
}

/** Vercel Cron stuurt Authorization: Bearer $CRON_SECRET. Zonder CRON_SECRET draait er niets (ook niet "Bearer undefined"). */
export function cronAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  return !!secret && safeEqual(req.headers.get("authorization"), `Bearer ${secret}`);
}

/** Webhooks: geheim in de header (voorkeur) of, voor diensten die geen headers kunnen zetten, ?secret=. */
type SecretName = "WEBHOOK_SECRET" | "SECURITYCHECK_SECRET" | "WEBSITE_WEBHOOK_SECRET";
export function webhookAuthorized(req: Request, envNames: SecretName | SecretName[] = "WEBHOOK_SECRET", opts: { allowQuery?: boolean } = {}) {
  const secrets = (Array.isArray(envNames) ? envNames : [envNames]).map((n) => process.env[n]).filter((s): s is string => !!s);
  const header = req.headers.get("x-webhook-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  const query = opts.allowQuery ? new URL(req.url).searchParams.get("secret") : null;
  return secrets.some((s) => safeEqual(header, s) || safeEqual(query, s));
}
