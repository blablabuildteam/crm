# Koppeling CRM ↔ Securitycheck

Live op `securitycheck-one.vercel.app` sinds 11 december 2026 (commit `ae1e467`). Gebouwd volgens de spec van het CRM, met een paar afwijkingen die hieronder staan.

## Wat het CRM-team nog moet doen

1. **CRM opnieuw deployen.** `SECURITYCHECK_SECRET` staat in het Vercel-project `crm` (production en preview), maar een env-wijziging werkt pas na een nieuwe deploy. Een testmelding met de juiste secret gaf op 11 december nog `401`.
2. **De webhook laten checken op `SECURITYCHECK_SECRET`.** In het project staat ook een `WEBHOOK_SECRET`. Securitycheck stuurt `SECURITYCHECK_SECRET` mee in `x-webhook-secret`.
3. **Geen `callbackUrl` meer meesturen.** Securitycheck negeert dat veld. De melding gaat altijd naar `https://crm.blablabuild.com/api/webhooks/vibecheck` (env `CRM_WEBHOOK_URL` in Securitycheck).
4. **`consent.agreementDate` als `JJJJ-MM-DD` sturen**, anders volgt een `400`.
5. **Dubbele meldingen afvangen op `runId`.** Als het CRM traag of even onbereikbaar is, probeert Securitycheck het opnieuw. Zo kan dezelfde melding twee keer aankomen.

De secret zelf hoeft niemand te kopiëren, want hij staat al in beide projecten. Wie hem toch nodig heeft (bijvoorbeeld om te testen), kan hem bij Jesse opvragen.

## Afwijkingen van de spec

- **Callback-URL alleen uit de env.** In de spec stuurde Securitycheck het gedeelde geheim naar de URL die in het verzoek stond. Een bug in het CRM kon de sleutel dan naar een vreemde server sturen.
- **Tijdstip van toestemming is ons eigen tijdstip.** `consent.at` wordt genegeerd. Als tijdstip geldt het moment waarop het verzoek bij Securitycheck binnenkomt. De tekendatum, de offerte en wie de scan startte horen in `consent.text`, want die tekst wordt als toestemmingsbewijs opgeslagen (maximaal 2000 tekens).
- **Status staat expliciet in `status`.** `done` heeft altijd een rapport, `failed` nooit. `error` is maximaal 300 tekens.
- **Een mislukte melding maakt een scan niet kapot.** Als het CRM onbereikbaar blijft, staat de scan gewoon in Securitycheck en krijgt het CRM geen bericht. Per poging wacht Securitycheck maximaal 10 seconden. Redirects worden niet gevolgd.
- **Domein wordt opgeschoond.** `https://www.acme.nl/pad` wordt `acme.nl`, net als in het formulier.
- **Niveau 2 mag vanuit het CRM.** Bewust zo besloten. Alles wat geen `2` is, wordt niveau 1.

## Scan starten: `POST /api/crm/scans`

```http
POST https://securitycheck-one.vercel.app/api/crm/scans
Authorization: Bearer <SECURITYCHECK_SECRET>
Content-Type: application/json

{
  "domain": "acme.nl",
  "level": 1,
  "crmCompanyId": "uuid",
  "consent": {
    "text": "Opdracht voor de Vibe Check getekend op 2026-12-09 (offerte 41). De klant gaf toestemming voor niveau 1 (passief) op acme.nl. Gestart door kevin vanuit het CRM.",
    "agreementDate": "2026-12-09"
  }
}
```

Verplicht: `domain`, `consent.text`, `consent.agreementDate`. Optioneel: `level` (1 of 2, standaard 1) en `crmCompanyId` (maximaal 100 tekens, komt terug in de melding). Andere velden (`callbackUrl`, `consent.at`, `agreementRef`, `approvedBy`, `source`) mogen erin staan maar worden genegeerd. Zet wat ertoe doet in `consent.text`.

Antwoorden:

| Status | Body |
|---|---|
| `200` | `{ "runId": "...", "scanUrl": "https://securitycheck-one.vercel.app/scans/<runId>" }` |
| `401` | `unauthorized` (platte tekst): sleutel ontbreekt, is fout of staat niet als `Bearer` |
| `400` | `{ "error": "Ongeldig domein, bijvoorbeeld blablabuild.com" }` |
| `400` | `{ "error": "Toestemming ontbreekt: tekst en tekendatum (JJJJ-MM-DD) zijn verplicht" }` |

De `error`-tekst kan het CRM direct tonen. De scan draait met het standaardmodel uit de admin van Securitycheck.

## Terugmelding: `POST` naar de CRM-webhook

```http
POST https://crm.blablabuild.com/api/webhooks/vibecheck
x-webhook-secret: <SECURITYCHECK_SECRET>
Content-Type: application/json

{
  "runId": "wrun_...",
  "domain": "acme.nl",
  "level": 1,
  "crmCompanyId": "uuid",
  "status": "done",
  "grade": "C",
  "headline": "Eén zin met het belangrijkste lek",
  "counts": { "critical": 0, "high": 1, "medium": 3, "low": 2, "info": 4 },
  "reportUrl": "https://securitycheck-one.vercel.app/scans/wrun_...",
  "finishedAt": "2026-12-11T10:30:00.000Z"
}
```

- `status: "failed"` heeft `grade` en `headline` op `null`, `counts` leeg en een `error` met de reden.
- `crmCompanyId` ontbreekt bij scans die niet uit het CRM komen (het formulier of een Claude Code-sessie). Koppel die op `domain`.
- Vondsten zelf gaan nooit naar het CRM. Die staan achter `reportUrl`, en daarvoor moet je inloggen op Securitycheck.
- Het CRM moet met een `2xx` antwoorden. Al het andere telt als mislukt en wordt bij workflowscans opnieuw geprobeerd.

## Testen

Webhook van het CRM, na de redeploy:

```bash
curl -X POST https://crm.blablabuild.com/api/webhooks/vibecheck \
  -H "Content-Type: application/json" -H "x-webhook-secret: $SECURITYCHECK_SECRET" \
  -d '{"runId":"test-1","domain":"blablabuild.com","level":1,"status":"done","grade":"C","headline":"Testmelding","counts":{"high":1}}'
```

Ingang van Securitycheck, zonder een scan te starten (geeft `400` op het domein, dus de sleutel klopt):

```bash
curl -X POST https://securitycheck-one.vercel.app/api/crm/scans \
  -H "Authorization: Bearer $SECURITYCHECK_SECRET" -H "Content-Type: application/json" \
  -d '{"domain":"x"}'
```
