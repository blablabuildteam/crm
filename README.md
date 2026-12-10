# Vibe Check CRM

Acquisitie-CRM: bedrijven sourcen uit **Apollo**, in **doelgroepen** zetten, **varianten** van de vibe-check-boodschap testen, en precies zien wie benaderd is, wie opent/klikt/reageert en wie een vibe check boekt. Positieve replies en geboekte vibe checks gaan naar **Slack**.

## Hoe het werkt

```
Apollo (zoeken + verrijken) ──► Doelgroep ──► Campagne ──► Varianten A/B/C
                                                    │
                       per contact: variant kiezen (Thompson sampling)
                       + door een mens goedgekeurde hook ({{vibe_hook}}; Claude mag concepten schrijven binnen de 5 regels)
                                                    │
                                   Apollo sequence (verzending + tracking)
                                                    │
        cron elke 30 min ◄── sent / opened / clicked / replied / bounced
                                                    │
     reply-tekst (webhook of plakken) ──► Claude classificeert ──► positief? ──► Slack #acquisitie
     Cal.com booking webhook ───────────────────────────────────► Slack #vibe-check
```

- **Verzending gebeurt in Apollo** (één sequence per variant). Het CRM bepaalt *wie* *welke* variant krijgt en zet de goedgekeurde hook in een custom field.
- **Methodiek**: zie `/playbook` in de app (5 regels, 4 formats, varianten testen). Claude doet research, schrijft concepten binnen de regels en checkt; een mens keurt elke hook goed.
- **Login**: eigen loginpagina met ondertekende sessie-cookie. Gebruikers via `CRM_USER`/`CRM_PASSWORD` of `CRM_USERS="naam:ww,naam2:ww2"`.
- **Lokaal ontwikkelen**: een `DATABASE_URL` naar localhost gebruikt automatisch de `pg`-driver.
- **Tracking**: `/api/cron/sync` haalt per sequence de verstuurde mails + opens/clicks/replies/bounces op en maakt er events van (gededupliceerd).
- **Replies**: Apollo levert via de API geen reply-tekst. Zet een forward/automation op die replies naar `/api/webhooks/reply` stuurt, of plak een reply op de contactpagina. Claude labelt: positive / interested_later / not_interested / ooo / unsubscribe / wrong_person.
- **Suppressie**: afmeldingen, klachten en bounces komen automatisch op de suppressielijst; bestaande klanten/partners voeg je handmatig toe (e-mail of heel domein).
- **Funnel per variant** met z-score op positieve replies, zodat je niet op toeval stuurt.

## Setup

1. `npm ci`
2. Neon Postgres koppelen (Vercel → Storage → Neon) → `DATABASE_URL`
3. Migraties draaien automatisch bij elke Vercel-build (`vercel-build`); lokaal: `npm run db:migrate`
4. In Apollo:
   - Custom contact field **vibe_hook** aanmaken (tekst).
   - Per variant een sequence aanmaken; gebruik `{{first_name}}` en `{{vibe_hook}}` in stap 1.
   - Mailbox(en) koppelen.
5. Env vars invullen (zie `.env.example`), deploy, open `/settings` voor de sequence-, mailbox- en custom-field-ID's.
6. Slack: maak een Slack-app met *Incoming Webhooks*, één webhook voor het acquisitiekanaal en één voor het vibe-check kanaal.
7. Cal.com (of ander boekingssysteem): webhook `BOOKING_CREATED` → `https://<app>/api/webhooks/booking?secret=<WEBHOOK_SECRET>`.

Cron: `vercel.json` draait elke 30 min tijdens kantooruren; dit vereist Vercel Pro (Hobby = 1x per dag).

## Bezorging (deliverability) checklist

- **Nooit vanaf het hoofddomein.** Gebruik 1-3 aparte verzenddomeinen (bv. `blablabuild-team.nl`) die doorlinken naar de echte site.
- SPF, DKIM en DMARC (`p=none` → later `quarantine`) op elk verzenddomein; custom tracking domain in Apollo.
- Mailboxen 2-3 weken opwarmen; daarna max ~30-50 koude mails per mailbox per dag (`dailyNewContactLimit`).
- Alleen `verified` e-mailadressen (staat hard in de inschrijflogica). Bounce > 2% → pauzeren.
- Platte tekst, geen afbeeldingen, max 1 link (liefst 0 in mail 1), open tracking eventueel uit: het kost bezorging en is onbetrouwbaar.
- Altijd een makkelijke afmeldregel ("laat het weten als dit niet relevant is, dan mail ik je niet meer").

## AVG / Telecommunicatiewet

Koude e-mail aan een persoonlijk zakelijk adres (`jan@bedrijf.nl`) valt in NL onder strengere regels dan algemene adressen. Leg per doelgroep de grondslag vast (veld `lawful_basis`), houd de suppressielijst heilig, en laat dit één keer checken door iemand met juridische kennis.

## Scripts

- `npm run dev` – lokaal
- `npm run db:generate` / `npm run db:migrate` – Drizzle-migraties
- `npm run typecheck`, `npm run lint`, `npm run build`
