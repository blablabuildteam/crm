# blablabuild CRM

Het CRM van blablabuild: live op **https://crm.blablabuild.com**. Eén plek voor alle acquisitie: bedrijven sourcen uit
Apollo, persoonlijke mails vanuit je eigen Gmail, aanvragen van de website, de gratis scan en de betaalde Vibe Check.
De Vibe Check is één van de strategieën, niet de enige.

| Wat | Waar |
| --- | --- |
| Hoe het in elkaar zit (stromen, tabellen, waarom zo) | [`docs/architectuur.md`](docs/architectuur.md) |
| Er gaat iets mis: wat nu? | [`docs/runbook.md`](docs/runbook.md) |
| Lokaal draaien, tests, CI, migraties | [`docs/ontwikkelen.md`](docs/ontwikkelen.md) |
| Koppeling met Securitycheck (scans) | [`docs/securitycheck-koppeling.md`](docs/securitycheck-koppeling.md) |
| De werkwijze voor outreach (5 regels, formats) | `/playbook` in de app |

## In het kort

```
Apollo ──► Doelgroep ──► Campagne ──► Varianten A/B/C ──► Gmail (eigen adres, werkdagen 8:30–17:30 NL)
                                                              │
               inbox elke 15 min ◄────────────────────────────┘
               reply → reeks stopt → Claude labelt → positief? → Slack
               bounce/afmelding → suppressielijst

blablabuild.com ──► aanvraag (gesprek of gratis scan) ──► taak + Slack ──► scan via Securitycheck ──► rapport terug
Cal.com ──► geboekt gesprek ──► reeksen van het hele bedrijf stoppen
```

- **Nooit dubbel mailen.** Elke mail wordt eerst geclaimd; twee cron-runs tegelijk kunnen niet. Twijfelgevallen
  (verstuurd, maar opslaan mislukte) komen ter controle in Instellingen en worden nooit automatisch opnieuw verstuurd.
- **Stoppen gaat voor alles.** Een reply, boeking, website-aanvraag of fasewijziging stopt eerst de reeks (van het
  hele bedrijf als het positief is), pas daarna komt de rest. Ook als Claude of Slack faalt.
- **Nooit benaderen:** klanten, partners, afmelders, bounces en security-/pentestbedrijven. Suppressie werkt op
  e-mailadres, e-maildomein én bedrijfsdomein.
- **Geen scan zonder toestemming.** Prospects krijgen alleen publieke signalen (DNS-mailcheck, security.txt). Een
  scan kan pas na een getekende opdracht, of als gratis scan op het eigen domein van de aanvrager, met toestemming van
  het websiteformulier (max 30 dagen oud, één keer bruikbaar).
- **Zelflerend:** varianten worden verdeeld met Thompson sampling, vangrails pauzeren wat de afzender schaadt, en elke
  maandag doet Claude voorstellen op basis van de resultaten (een mens keurt goed).

## Snel starten (lokaal)

```bash
npm ci
cp .env.example .env.local   # vul DATABASE_URL in (localhost gebruikt automatisch de pg-driver)
npm run db:migrate
npm run dev
```

Alles controleren voor je pusht:

```bash
npm run check   # typecheck + lint + tests + build
```

Tests draaien tegen een echte Postgres (`TEST_DATABASE_URL`, standaard `postgres://postgres@localhost:5499/postgres`);
alle externe diensten (Gmail, Apollo, Claude, Slack, Securitycheck) zijn nagebootst. Zie [`docs/ontwikkelen.md`](docs/ontwikkelen.md).

## Omgevingsvariabelen (Vercel)

| Variabele | Nodig voor |
| --- | --- |
| `DATABASE_URL` | Neon Postgres |
| `AUTH_SECRET` | **Verplicht.** Sessies en versleuteling van Gmail-tokens. Liefst 32+ tekens. Wijzigen = iedereen opnieuw inloggen + Gmail opnieuw koppelen |
| `CRM_USER` + `CRM_PASSWORD`, of `CRM_USERS="naam:ww,naam2:ww2"` | Inloggen. Wachtwoord wijzigen logt die gebruiker overal uit |
| `CRON_SECRET` | Vercel-cron (zonder deze draait geen enkele cron) |
| `WEBHOOK_SECRET` | `/api/webhooks/{reply,booking,scan}` (header `x-webhook-secret` of `Authorization: Bearer`) |
| `WEBSITE_WEBHOOK_SECRET` | `/api/webhooks/website` (op blablabuild.com heet hij `CRM_WEBHOOK_SECRET`) |
| `SECURITYCHECK_SECRET` | Beide richtingen met Securitycheck (zelfde waarde in beide projecten) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Gmail koppelen (OAuth, consent screen *Internal*, redirect `https://<app>/api/google/callback`) |
| `APOLLO_API_KEY` (of `APOLLO_KEY`) | Sourcen en verrijken (kost credits) |
| `ANTHROPIC_API_KEY` | Hooks, reply-labels, leerrapport |
| `SLACK_WEBHOOK_ACQUISITIE`, `SLACK_WEBHOOK_VIBECHECK` | Meldingen |
| `APP_URL` | Links in Slack-meldingen |

Wat ontbreekt, staat rood in `/settings`.

## Cron (vercel.json)

- `/api/cron/mail` elke 15 min op werkdagen: eerst de inbox lezen (replies stoppen reeksen), dan LinkedIn-taken
  klaarzetten, dan versturen (alleen binnen het venster en niet op Nederlandse feestdagen).
- `/api/cron/sync` elk uur op werkdagen: Apollo-sync, vangrails, (maandag) het leerrapport, en daarna pas nieuwe
  inschrijvingen.

## AVG / Telecommunicatiewet

Koude e-mail aan een persoonlijk zakelijk adres valt in NL onder strenge regels. Per contact staat de grondslag in
`lawful_basis`, de suppressielijst is heilig, en wie zich afmeldt wordt nooit meer gemaild. Inhoud van mail die niet
van een prospect komt, wordt niet opgeslagen (alleen het bericht-id, om het niet twee keer te lezen).
