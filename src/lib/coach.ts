import { promises as dns } from "node:dns";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { checkMailDomain } from "@/lib/mailcheck";

export type CoachStep = { key: string; phase: "Inrichten" | "Leads" | "Vandaag" | "Leren"; done: boolean; title: string; why: string; href: string; cta: string };

/**
 * "Wat nu?": leest de echte stand van zaken en zegt wat de volgende stap is.
 * Volgorde = de volgorde waarin het moet; de eerste open stap is de belangrijkste.
 */
export async function coachSteps(): Promise<CoachStep[]> {
  const n = (q: ReturnType<typeof sql>) => sql<number>`(${q})::int`;
  const [[k]] = await Promise.all([db().select({
    mailboxes: n(sql`select count(*) from mailboxes where active`),
    boxDomain: sql<string | null>`(select split_part(email, '@', 2) from mailboxes where active order by created_at limit 1)`,
    groupsFilled: n(sql`select count(distinct target_group_id) from target_group_members`),
    verified: n(sql`select count(*) from contacts where email_status = 'verified'`),
    activeCampaigns: n(sql`select count(*) from campaigns where status = 'active'`),
    anyCampaign: n(sql`select count(*) from campaigns`),
    sent: n(sql`select count(*) from events where type = 'sent'`),
    tasksDue: n(sql`select count(*) from tasks where status = 'open' and due_at <= now()`),
    positiveOpen: n(sql`select count(*) from contacts where stage = 'positive'`),
    proposals: n(sql`select count(*) from learnings where status = 'open'`),
    hookDrafts: n(sql`select count(*) from contacts where hook_draft is not null and hook is null`),
  }).from(sql`(select 1) x`)]);

  const domain = k.boxDomain ?? new URL(process.env.APP_URL ?? "https://blablabuild.com").hostname.split(".").slice(-2).join(".");
  const [mail, dkim] = await Promise.all([
    checkMailDomain(domain).catch(() => null),
    dns.resolveTxt(`google._domainkey.${domain}`).then((r) => r.some((x) => /v=DKIM1/i.test(x.join("")))).catch(() => false),
  ]);
  const spfOk = !!mail?.spf && /_spf\.google\.com/i.test(mail.spf);
  const dmarcOk = !!mail?.dmarcPolicy && mail.dmarcPolicy !== "none";
  const env = (x: string) => !!process.env[x];

  return [
    { key: "google", phase: "Inrichten", done: env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET"), title: "Google-koppeling instellen",
      why: "Zonder GOOGLE_CLIENT_ID en GOOGLE_CLIENT_SECRET in Vercel kan het CRM geen mail versturen.", href: "/settings", cta: "Hoe" },
    { key: "ai", phase: "Inrichten", done: env("ANTHROPIC_API_KEY"), title: "Claude-sleutel toevoegen",
      why: "ANTHROPIC_API_KEY in Vercel: nodig voor hooks, het lezen van replies en het wekelijkse leerrapport.", href: "/settings", cta: "Hoe" },
    { key: "mailbox", phase: "Inrichten", done: k.mailboxes > 0, title: "Gmail koppelen (kevin@ en xennith@)",
      why: "Elke mailbox verstuurt max. 60 mails per dag; met twee haal je het dubbele.", href: "/settings", cta: "Koppelen" },
    { key: "spf", phase: "Inrichten", done: spfOk && dkim, title: `Mail-DNS van ${domain} (SPF + DKIM)`,
      why: `${spfOk ? "SPF klopt" : "SPF mist include:_spf.google.com"} · ${dkim ? "DKIM staat aan" : "DKIM ontbreekt (Google Admin → Gmail → Authenticate email)"}. Zonder dit landt koude mail in spam.`, href: "/settings", cta: "Details" },
    { key: "dmarc", phase: "Inrichten", done: dmarcOk || !(spfOk && dkim), title: "DMARC naar quarantine",
      why: "Als SPF en DKIM een week goed gaan: zet DMARC op p=quarantine. Beter voor je inbox-plaatsing (en je bent zelf niet spoofbaar).", href: "/settings", cta: "Details" },
    { key: "users", phase: "Inrichten", done: env("CRM_USERS"), title: "Eigen login per persoon",
      why: "CRM_USERS=kevin:…,xennith:… — dan werkt 'Mijn taken' en zie je wie wat deed.", href: "/settings", cta: "Hoe" },
    { key: "slack", phase: "Inrichten", done: env("SLACK_WEBHOOK_ACQUISITIE"), title: "Slack-meldingen aanzetten",
      why: "SLACK_WEBHOOK_ACQUISITIE (en _VIBECHECK) in Vercel: dan krijg je positieve replies, vangrails en het leerrapport in Slack.", href: "/settings", cta: "Hoe" },
    { key: "source", phase: "Leads", done: k.groupsFilled > 0 && k.verified >= 20, title: "Eerste bedrijven binnenhalen",
      why: `${k.verified} geverifieerde e-mailadressen. Begin met Sweet spot of de Dutch Dragons-lijst.`, href: "/target-groups", cta: "Doelgroepen" },
    { key: "campaign", phase: "Leads", done: k.activeCampaigns > 0, title: k.anyCampaign ? "Campagne aanzetten" : "Campagne aanmaken (met startpakket)",
      why: "Pas aanzetten als de stappen hierboven klaar zijn: dan gaan er elke werkdag nieuwe mensen in.", href: k.anyCampaign ? "/campaigns" : "/target-groups", cta: k.anyCampaign ? "Campagnes" : "Doelgroepen" },
    { key: "hooks", phase: "Vandaag", done: k.hookDrafts === 0, title: `${k.hookDrafts} hook-concepten goedkeuren`,
      why: "Claude schreef een persoonlijke openingszin; een mens keurt hem goed voordat hij verstuurd wordt.", href: "/research", cta: "Bekijken" },
    { key: "tasks", phase: "Vandaag", done: k.tasksDue === 0, title: `${k.tasksDue} taken voor vandaag`,
      why: "LinkedIn-stappen en follow-ups die nu klaarstaan.", href: "/today", cta: "Vandaag" },
    { key: "positive", phase: "Vandaag", done: k.positiveOpen === 0, title: `${k.positiveOpen} positieve reacties opvolgen`,
      why: "Binnen een paar uur reageren verdubbelt de kans op een gesprek.", href: "/people?stage=positive", cta: "Opvolgen" },
    { key: "learn", phase: "Leren", done: k.proposals === 0, title: `${k.proposals} verbetervoorstellen van Claude`,
      why: k.sent < 40 ? "Komt vanzelf zodra er genoeg verstuurd is." : "Tests om je mails te verbeteren, op basis van de resultaten.", href: "/insights#leren", cta: "Bekijken" },
  ];
}
