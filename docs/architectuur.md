# Architectuur

Next.js 16 (App Router, `src/proxy.ts` in plaats van middleware) op Vercel (`fra1`), Postgres op Neon via Drizzle.
Alle schrijfacties lopen via server actions in `src/app/(app)/actions.ts` of via de API-routes onder `src/app/api`.
De bedrijfslogica staat in `src/lib/services/*`; pagina's lezen alleen.

## Mappen

| Map | Wat |
| --- | --- |
| `src/app/(app)` | De schermen (na inloggen). `actions.ts` = alle knoppen en formulieren |
| `src/app/api/cron` | `mail` (elke 15 min) en `sync` (elk uur), alleen met `CRON_SECRET` |
| `src/app/api/webhooks` | Binnenkomend: `website`, `vibecheck`, `scan`, `reply`, `booking` |
| `src/lib/services` | Bedrijfslogica: `mail`, `enroll`, `stop`, `events`, `inbound`, `vibecheck`, `freescan`, `sourcing`, `learn`, `tasks` |
| `src/lib` | Hulpstukken zonder database: `schedule` (venster, feestdagen), `domain` (normaliseren), `roles`, `exclusions`, `signals`, `securitytxt`, `gmail`, `auth`, `session`, `lock` |
| `src/db/schema.ts` | Alle tabellen; migraties in `drizzle/` |
| `tests/` | Unit- en integratietests (zie `docs/ontwikkelen.md`) |

## Inloggen en beveiliging

- Sessie = ondertekende cookie (HMAC met `AUTH_SECRET`) met gebruiker, vervaltijd en een vingerafdruk van het
  wachtwoord. Wachtwoord gewijzigd of gebruiker uit `CRM_USERS`: alle sessies van die gebruiker vervallen meteen.
- `src/proxy.ts` stuurt niet-ingelogde bezoekers naar `/login`, maar server actions zijn ook los aan te roepen. Daarom
  begint **elke** server action met `await requireUser()`; een test (`tests/integration/auth.test.ts`) dwingt dat af.
- Inlogpogingen: max 8 mislukte per IP of gebruikersnaam per 15 minuten (`login_attempts`).
- Na inloggen alleen terug naar een intern pad (`safeNext`): geen open redirect.
- Webhooks: geheim in `x-webhook-secret` of `Authorization: Bearer`, vergeleken in constante tijd. `?secret=` alleen
  waar de afzender geen headers kan zetten (Cal.com, zelfscan).
- Security-headers in `next.config.ts` (geen framing, HSTS, nosniff, strikte referrer). Alles staat op noindex.
- Externe links uit data gaan door `safeUrl` (alleen http/https).

## Verzenden (src/lib/services/mail.ts)

```
cron/mail ── lock "cron:mail" ──► syncInbox ──► materializeTasks ──► sendDue
```

`sendDue`, per mailbox (een fout bij één mailbox stopt de andere niet):

1. Inbox niet gelezen in de laatste 40 minuten? Dan niets versturen: misschien heeft iemand al geantwoord.
2. Wat is aan de beurt: actieve inschrijving, actieve campagne, actieve variant, e-mailstap, binnen het venster.
3. **Claim**: `status active → sending` in één update. Alleen wie de rij omzet, verstuurt. Twee runs tegelijk kunnen
   dus nooit dezelfde mail versturen.
4. Laatste checks vlak voor verzenden: fase van persoon en bedrijf, suppressie (e-mail, e-maildomein, bedrijfsdomein),
   geen open `{{variabelen}}`.
5. Versturen. Tijdelijke fout (429/5xx/netwerk): terug naar `active`, opnieuw over `attempts × 30` minuten, na 3 keer
   `failed`. Blijvende fout (4xx): `failed`. 401: mailbox krijgt een foutmelding en stopt voor deze run.
6. Gelukt: bericht en event opslaan, volgende stap plannen (werkdagen, feestdagen tellen niet). Mislukt dát opslaan,
   dan blijft de rij op `sending` staan en verschijnt hij na 20 minuten in **Instellingen → Verzendingen
   controleren**. Hij wordt nooit automatisch opnieuw verstuurd.

`syncInbox` leest per mailbox `newer_than:7d -from:me` (ook gearchiveerde mail), max 300 berichten, en verwerkt
alles wat nog niet bekend is:

- **Bounce**: reeks stopt, adres op de suppressielijst.
- **Reply** (op gesprek, op afzender, of een collega op hetzelfde bedrijfsdomein): eerst `stopSequence`, dan pas Claude
  (`classifyReply`). Positief = hele bedrijf stopt + Slack. Faalt Claude, dan stopt het hele bedrijf toch (veilig).
- **Afwezig** (OOO): de reeks gaat verder, maar alleen als hij vóór de reply actief was.
- Mail van niet-prospects: alleen het bericht-id wordt onthouden (`seen_messages`), geen inhoud.
- `lastSyncAt` wordt alleen bijgewerkt als alles gelukt is; anders krijgt de mailbox een foutmelding.

## Inschrijven (src/lib/services/enroll.ts)

Per campagne, onder lock `enroll` (en in de cron na elkaar, nooit parallel): per bedrijf in de doelgroep founder en
tech (zie `roles.ts`), alleen `verified` e-mail, nooit als het bedrijf klant/in gesprek/afgemeld is, nooit als het
domein op de suppressielijst staat, nooit een security-bedrijf, nooit iemand die al in een andere campagne zit. De
tweede persoon van een bedrijf start twee werkdagen later, vanuit dezelfde mailbox.

## Stoppen (src/lib/services/stop.ts)

- `stopSequence(contact)`: deze persoon stopt (ook in Apollo-sequences).
- `stopCompany(contact)`: iedereen van dat bedrijf stopt (`stopped_colleague`).

Wordt aangeroepen bij: reply, bounce, boeking, website-aanvraag, zelfscan, handmatige fasewijziging voorbij
"engaged", en toevoegen aan de suppressielijst.

## Website, gratis scan en Vibe Check

```
blablabuild.com ─► /api/webhooks/website ─► handleWebsiteRequest
   koppelt op e-mail; ?ref= alleen als het dezelfde persoon is (collega met doorgestuurde link = eigen contact,
   zelfde bedrijf); anders nieuw bedrijf + contact; reeksen stoppen; fase positief; taak + Slack;
   herkomst (Google Ads-klik, UTM) gaat mee, kapotte herkomst kost nooit de lead.

Gratis scan (pre-scan) ─► startVibeCheck(prescan)
   alleen niveau 1, alleen het aangevraagde domein, toestemming max 30 dagen oud en één keer bruikbaar;
   e-mail moet bij het domein horen (het CRM rekent dit zelf na) of handmatig bevestigd zijn.

Vibe Check (betaald) ─► startVibeCheck
   alleen bij fase Vibe check/voorstel/klant, met tekendatum (niet in de toekomst) en expliciete bevestiging;
   niveau 2 (actief) alleen met een extra vinkje.

Securitycheck ─► /api/webhooks/vibecheck ─► handleVibeCheckReport
   koppelt op crmCompanyId → runId → domein; dubbel = genegeerd; ouder rapport overschrijft geen nieuwer.
```

Zie ook [`securitycheck-koppeling.md`](securitycheck-koppeling.md).

## Sourcen (src/lib/services/sourcing.ts)

Apollo-bedrijfszoeker (gratis) → per bedrijf de beste founder en tech kiezen → alleen die twee verrijken (kost
credits). Bescherming tegen verspilling:

- Security-/pentestbedrijven worden uitgesloten vóór de verrijking, en nogmaals op het volledige profiel erna.
- Domeinen op de suppressielijst worden overgeslagen; bedrijven die al klant of in gesprek zijn, krijgen geen nieuwe
  personen.
- Hetzelfde domein = hetzelfde bedrijf (geen dubbele records naast een website-aanvraag).
- Lijstimport: alleen exacte treffers (domein of precies dezelfde naam) gaan meteen; een gelijkende naam wacht op
  "Klopt" of "Verkeerd".

## Leren

- **Verdeling**: Thompson sampling op positieve replies per variant (`ALLOCATION=even` voor strikt gelijk).
- **Vangrails** (elk uur): mailbox > 4% bounces of variant > 2% afmeldingen/spam bij ≥ 40 verstuurd → pauze + Slack.
  Telt alleen events van die inschrijving, en alleen sinds de laatste keer aanzetten.
- **Leerrapport** (maandag): Claude leest de resultaten en doet voorstellen (nieuwe variant, variant pauzeren); een
  mens keurt goed in `/insights`. Max één poging per 6 uur als Claude faalt.

## Datamodel (belangrijkste tabellen)

| Tabel | Wat |
| --- | --- |
| `companies` | Bedrijf, fase, tier/labels, signalen (`mail_check`, `security_txt`), `website_request`, `vibe_check(_run)` |
| `contacts` | Persoon, rol (founder/tech), e-mail + status, `ref_code`, hook |
| `target_groups` (+ `_members`) | Doelgroep: Apollo-filters of geïmporteerde lijst, voortgang |
| `campaigns`, `variants`, `variant_steps` | Wat we sturen, welke varianten, welke stappen (mail/LinkedIn) |
| `enrollments` | Wie zit in welke campagne, welke stap, wanneer (`status`, `attempts`, `sending_at`) |
| `messages` | Verstuurde en ontvangen mail (alleen van prospects) |
| `events` | Alles wat er gebeurt (verstuurd, reply, bounce, boeking, scan); dedupe op `(source, external_id)` |
| `suppressions` | Nooit mailen: e-mail of domein, met reden |
| `tasks` | Wat een mens moet doen (LinkedIn, opvolgen, scan bespreken) |
| `learnings` | Leerrapporten, voorstellen, vangrail-meldingen |
| `mailboxes` | Gekoppelde Gmail-adressen (token versleuteld met `AUTH_SECRET`), limieten, laatste fout |
| `locks`, `login_attempts`, `seen_messages` | Techniek: locks over serverless heen, inlogrem, gelezen mail |
