import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ANGLES, OFFERS } from "@/lib/angles";
import { FORMATS, type FormatKey } from "@/lib/playbook";
import { ROLE_LABEL } from "@/lib/roles";

/** Eén rij per inschrijving (één persoon in één reeks) met alles waarop je kunt vergelijken en de uitkomsten. */
export type Row = {
  id: string; campaign: string; campaign_id: string; target_group: string | null; vkey: string; vname: string;
  angle: string | null; offer: string | null; format: string | null; tested: string | null; hooked: boolean;
  role: string | null; tier: string | null; labels: string[] | null; owner: string | null;
  first_body: string | null; has_li: boolean;
  reached: boolean; replied: boolean; positive: boolean; meeting: boolean; scanned: boolean; bounced: boolean; negative: boolean;
};

export async function insightRows(opts: { days?: number; campaignId?: string; tier?: string }) {
  const since = opts.days ? new Date(Date.now() - opts.days * 864e5) : new Date(0);
  const r = await db().execute(sql`
    select e.id, c.name as campaign, c.id as campaign_id, tg.name as target_group, v.key as vkey, v.name as vname,
      v.angle, v.offer, v.format, v.tested_variable as tested, e.hook_snapshot is not null as hooked,
      ct.role, co.tier, co.labels, mb.owner,
      (select s.body from variant_steps s where s.variant_id = v.id and s.channel = 'email' order by s.step_no limit 1) as first_body,
      exists (select 1 from variant_steps s where s.variant_id = v.id and s.channel like 'linkedin%') as has_li,
      (bool_or(ev.type = 'sent') or e.status = 'pushed') as reached,
      coalesce(bool_or(ev.type in ('replied', 'linkedin_reply')), false) as replied,
      coalesce(bool_or(ev.type = 'positive_reply'), false) as positive,
      coalesce(bool_or(ev.type = 'meeting_booked'), false) as meeting,
      coalesce(bool_or(ev.type = 'scan_completed'), false) as scanned,
      coalesce(bool_or(ev.type = 'bounced'), false) as bounced,
      coalesce(bool_or(ev.type in ('unsubscribed', 'spam_complaint', 'negative_reply')), false) as negative
    from enrollments e
    join variants v on v.id = e.variant_id
    join campaigns c on c.id = e.campaign_id
    left join target_groups tg on tg.id = c.target_group_id
    left join contacts ct on ct.id = e.contact_id
    left join companies co on co.id = ct.company_id
    left join mailboxes mb on mb.id = e.mailbox_id
    left join events ev on ev.contact_id = e.contact_id and ev.occurred_at >= e.enrolled_at
    where e.enrolled_at >= ${since} and e.status <> 'failed'
      ${opts.campaignId ? sql`and c.id = ${opts.campaignId}` : sql``}
      ${opts.tier ? sql`and co.tier = ${opts.tier}` : sql``}
    group by e.id, v.id, c.id, tg.name, ct.role, co.tier, co.labels, mb.owner`);
  return (r.rows as unknown as Row[]).filter((x) => x.reached);
}

/** "Warm" = wat we willen: een positieve reply, een geboekt gesprek of een gedane zelfscan. */
export const isWarm = (r: Row) => r.positive || r.meeting || r.scanned;
const LINK = /\{\{\s*(scan_link|voorbeeldrapport|boekingslink)\s*\}\}|https?:\/\//i;

export const DIMENSIONS: { key: string; name: string; why: string; of: (r: Row) => string }[] = [
  { key: "link", name: "Link in de eerste mail", why: "Direct een link (zelfscan, voorbeeldrapport) of eerst alleen een vraag.", of: (r) => (LINK.test(r.first_body ?? "") ? "Met link in 1e mail" : "Zonder link in 1e mail") },
  { key: "angle", name: "Angle", why: "Welke pijn we aanspreken.", of: (r) => (r.angle ? ANGLES[r.angle]?.name ?? r.angle : "Geen angle") },
  { key: "offer", name: "Aanbod", why: "Wat we vragen of weggeven.", of: (r) => (r.offer ? OFFERS[r.offer]?.name ?? r.offer : "Geen aanbod") },
  { key: "format", name: "Format", why: "Opbouw van de eerste mail.", of: (r) => FORMATS[(r.format ?? "custom") as FormatKey]?.name ?? r.format ?? "Eigen" },
  { key: "role", name: "Rol", why: "Founder/CEO of CTO.", of: (r) => (r.role ? ROLE_LABEL[r.role] ?? r.role : "Onbekend") },
  { key: "tier", name: "Tier", why: "Hoe goed het bedrijf past.", of: (r) => (r.tier ? `Tier ${r.tier}` : "Geen tier") },
  { key: "sender", name: "Afzender", why: "Vanaf welke mailbox.", of: (r) => r.owner ?? "Apollo / onbekend" },
  { key: "channels", name: "Kanalen", why: "Alleen mail, of mail met LinkedIn-stappen.", of: (r) => (r.has_li ? "Mail + LinkedIn" : "Alleen mail") },
  { key: "hook", name: "Persoonlijke hook", why: "Met een door een mens geschreven openingszin of alleen het template.", of: (r) => (r.hooked ? "Met persoonlijke hook" : "Alleen template") },
  { key: "group", name: "Doelgroep", why: "Uit welke doelgroep de lead kwam.", of: (r) => r.target_group ?? "Geen doelgroep" },
  { key: "sector", name: "Sector", why: "Automatisch sectorlabel van het bedrijf.", of: (r) => r.labels?.find((l) => l.startsWith("sector:"))?.slice(7) ?? "onbekend" },
  { key: "variant", name: "Variant", why: "Elke variant los, over alle campagnes.", of: (r) => `${r.campaign} · ${r.vkey} ${r.vname}` },
];

export type Group = { label: string; n: number; replied: number; warm: number; meeting: number; bounced: number; negative: number; lo: number; hi: number };

/** Wilson-interval (90%) rond een percentage: hoe zeker we zijn bij dit aantal. */
export function wilson(k: number, n: number, z = 1.645) {
  if (!n) return [0, 0] as const;
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)] as const;
}

export function groupBy(rows: Row[], of: (r: Row) => string): Group[] {
  const m = new Map<string, Row[]>();
  for (const r of rows) { const k = of(r); m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m.entries()].map(([label, rs]) => {
    const warm = rs.filter(isWarm).length;
    const [lo, hi] = wilson(warm, rs.length);
    return { label, n: rs.length, replied: rs.filter((r) => r.replied).length, warm, meeting: rs.filter((r) => r.meeting).length, bounced: rs.filter((r) => r.bounced).length, negative: rs.filter((r) => r.negative).length, lo, hi };
  }).sort((a, b) => b.warm / (b.n || 1) - a.warm / (a.n || 1) || b.n - a.n);
}

export const MIN_N = 30;

/** Oordeel voor een dimensie: is de beste groep echt beter dan de rest (twee-proportie z-toets, eenzijdig)? */
export function verdict(groups: Group[]): { tone: "good" | "warn" | "neutral"; text: string } {
  const enough = groups.filter((g) => g.n >= MIN_N);
  if (groups.length < 2) return { tone: "neutral", text: "Maar één groep: nog niets te vergelijken." };
  if (enough.length < 2) return { tone: "neutral", text: `Te weinig data: minstens ${MIN_N} benaderd per groep nodig.` };
  const [best, ...rest] = enough;
  const rn = rest.reduce((s, g) => s + g.n, 0), rk = rest.reduce((s, g) => s + g.warm, 0);
  const p1 = best.warm / best.n, p2 = rk / rn, p = (best.warm + rk) / (best.n + rn);
  const se = Math.sqrt(p * (1 - p) * (1 / best.n + 1 / rn));
  const z = se ? (p1 - p2) / se : 0;
  if (z >= 1.645) return { tone: "good", text: `"${best.label}" werkt duidelijk beter (≥95% zeker).` };
  if (z >= 1.0) return { tone: "warn", text: `"${best.label}" lijkt beter, maar nog niet zeker. Blijf testen.` };
  return { tone: "neutral", text: "Nog geen duidelijk verschil." };
}
