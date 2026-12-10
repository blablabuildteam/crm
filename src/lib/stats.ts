import { sql } from "drizzle-orm";
import { db } from "@/db";

export type VariantFunnel = { variant_id: string; key: string; name: string; active: boolean; apollo_sequence_id: string | null; enrolled: number; sent: number; opened: number; clicked: number; replied: number; positive: number; meetings: number; bounced: number; unsub: number };

/** Funnel per variant, geteld in unieke inschrijvingen (niet in losse events). */
export async function variantFunnel(campaignId: string) {
  const r = await db().execute(sql`
    select v.id as variant_id, v.key, v.name, v.active, v.apollo_sequence_id,
      count(distinct e.id)::int as enrolled,
      count(distinct case when ev.type='sent' then e.id end)::int as sent,
      count(distinct case when ev.type='opened' then e.id end)::int as opened,
      count(distinct case when ev.type='clicked' then e.id end)::int as clicked,
      count(distinct case when ev.type='replied' then e.id end)::int as replied,
      count(distinct case when ev.type='positive_reply' then e.id end)::int as positive,
      count(distinct case when ev.type='meeting_booked' then e.id end)::int as meetings,
      count(distinct case when ev.type='bounced' then e.id end)::int as bounced,
      count(distinct case when ev.type in ('unsubscribed','spam_complaint') then e.id end)::int as unsub
    from variants v
    left join enrollments e on e.variant_id = v.id
    left join events ev on ev.contact_id = e.contact_id and ev.occurred_at >= e.enrolled_at
    where v.campaign_id = ${campaignId}
    group by v.id order by v.key`);
  return r.rows as unknown as VariantFunnel[];
}

/** Benadering van significantie: twee-proportie z-test op positieve replies t.o.v. variant A. */
export function zScore(p1: number, n1: number, p2: number, n2: number) {
  if (!n1 || !n2) return null;
  const a = p1 / n1, b = p2 / n2, p = (p1 + p2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return se ? (b - a) / se : null;
}
