/**
 * Slack via Incoming Webhooks (één webhook-URL per kanaal).
 * SLACK_WEBHOOK_ACQUISITIE -> intern acquisitie-kanon kanaal (positieve replies, hete leads)
 * SLACK_WEBHOOK_VIBECHECK  -> vibe-check kanaal (ingeplande vibe checks)
 */
type Channel = "acquisitie" | "vibecheck";

const envFor: Record<Channel, string> = {
  acquisitie: "SLACK_WEBHOOK_ACQUISITIE",
  vibecheck: "SLACK_WEBHOOK_VIBECHECK",
};

export async function notifySlack(channel: Channel, text: string, fields: Record<string, string | null | undefined> = {}, link?: string) {
  const url = process.env[envFor[channel]];
  if (!url) {
    console.warn(`[slack] ${envFor[channel]} niet gezet, bericht overgeslagen: ${text}`);
    return false;
  }
  const lines = Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `*${k}:* ${v}`);
  const blocks: unknown[] = [
    { type: "section", text: { type: "mrkdwn", text } },
  ];
  if (lines.length) blocks.push({ type: "section", text: { type: "mrkdwn", text: lines.join("\n") } });
  if (link) blocks.push({ type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Open in CRM" }, url: link }] });
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, blocks }) });
  if (!res.ok) console.error(`[slack] ${res.status} ${await res.text()}`);
  return res.ok;
}

export function crmUrl(path: string) {
  const base = process.env.APP_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
  return base + path;
}
