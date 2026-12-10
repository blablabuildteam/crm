# blablabuild CRM

Het CRM van blablabuild, voor meerdere acquisitiestrategieën (de Vibe Check is er één van): bedrijven sourcen uit **Apollo**, in **doelgroepen** zetten, **varianten** van de vibe-check-boodschap testen, en precies zien wie benaderd is, wie opent/klikt/reageert en wie een vibe check boekt. Positieve replies en geboekte vibe checks gaan naar **Slack**.

## Hoe het werkt

```
Apollo (zoeken + verrijken) ──► Doelgroep ──► Campagne ──► Varianten A/B/C
                                                    │
                       per contact: variant kiezen (Thompson sampling)
                       + door een mens goedgekeurde hook ({{vibe_hook}}; Claude mag concepten schrijven binnen de 5 regels)
                                                    │
               Gmail vanuit je eigen adres (stap 1 + 2 opvolgingen als reply in hetzelfde gesprek)
                                                    │
        cron elke 15 min ◄── inbox lezen: replies (reeks stopt) en bounces
                                                    │
     reply-tekst (Gmail, webhook of plakken) ──► Claude classificeert ──► positief? ──► Slack #acquisitie
     Cal.com booking webhook ───────────────────────────────────► Slack #vibe-check
```

- **Verzending via Gmail** (standaard): het CRM verstuurt platte-tekstmails vanuit je eigen Google Workspace-adres, op werkdagen 8:30–17:30 (NL), max 4 per kwartier en een daglimiet per adres. Opvolgingen gaan als reply in hetzelfde gesprek. Replies en bounces worden elke 15 min uit de inbox gelezen. Geen open-tracking (pixel kost bezorging); we meten op replies.
- **Apollo** levert de data (zoeken + verrijken). Per variant kun je alsnog "Apollo-sequence" kiezen; dan zet het CRM de hook in een custom field en verstuurt Apollo.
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
4. Gmail: Google Cloud → Gmail API aan → OAuth consent screen *Internal* → OAuth client (Web) met redirect `https://<app>/api/google/callback` → `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` in Vercel → in `/settings` op "Koppel Gmail". `AUTH_SECRET` moet gezet zijn (versleutelt het token).
5. Env vars invullen (zie `.env.example`), deploy. Alleen bij Apollo-verzending: custom field **vibe_hook**, sequences en mailbox in Apollo; ID's staan op `/settings`.
6. Slack: maak een Slack-app met *Incoming Webhooks*, één webhook voor het acquisitiekanaal en één voor het vibe-check kanaal.
7. Cal.com (of ander boekingssysteem): webhook `BOOKING_CREATED` → `https://<app>/api/webhooks/booking?secret=<WEBHOOK_SECRET>`.

Cron: `vercel.json` draait `/api/cron/mail` elke 15 min en `/api/cron/sync` elk uur tijdens kantooruren (Vercel Pro).

## Bezorging (deliverability) checklist

- **Vanaf het hoofddomein kan, mits klein**: persoonlijke, korte mails aan een kleine lijst (20–30/dag) zijn wat een mens ook zou sturen. Wil je opschalen, neem dan een tweede domein (bv. `blablabuild-team.nl`) en warm dat op.
- SPF, DKIM en DMARC (`p=none` → later `quarantine`) op elk verzenddomein (Google Workspace: DKIM aanzetten in de Admin console).
- Nieuwe adressen 2-3 weken opwarmen; daarna max ~30 koude mails per adres per dag (daglimiet per mailbox op `/settings`).
- Alleen `verified` e-mailadressen (staat hard in de inschrijflogica). Bounce > 2% → pauzeren.
- Platte tekst, geen afbeeldingen, max 1 link (liefst 0 in mail 1), open tracking eventueel uit: het kost bezorging en is onbetrouwbaar.
- Altijd een makkelijke afmeldregel ("laat het weten als dit niet relevant is, dan mail ik je niet meer").

## AVG / Telecommunicatiewet

Koude e-mail aan een persoonlijk zakelijk adres (`jan@bedrijf.nl`) valt in NL onder strengere regels dan algemene adressen. Leg per doelgroep de grondslag vast (veld `lawful_basis`), houd de suppressielijst heilig, en laat dit één keer checken door iemand met juridische kennis.

## Scripts

- `npm run dev` – lokaal
- `npm run db:generate` / `npm run db:migrate` – Drizzle-migraties
- `npm run typecheck`, `npm run lint`, `npm run build`
