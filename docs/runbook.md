# Runbook: er gaat iets mis, wat nu?

Elk probleem hieronder: wat je ziet, wat er aan de hand is, wat je doet.

## Inloggen

**Iedereen is uitgelogd.** Normaal na een wachtwoordwijziging (alleen die gebruiker), een nieuwe `AUTH_SECRET` (iedereen),
of een nieuwe versie van het sessieformaat. Gewoon opnieuw inloggen.

**"Te veel pogingen".** Na 8 mislukte pogingen per IP of gebruikersnaam is inloggen 15 minuten dicht. Wacht, of
controleer `CRM_USER`/`CRM_PASSWORD`/`CRM_USERS` in Vercel.

**"AUTH_SECRET ontbreekt".** Zet `AUTH_SECRET` in Vercel (bv. `openssl rand -base64 48`) en deploy opnieuw. Let op: een
nieuwe waarde betekent ook Gmail opnieuw koppelen (het token is ermee versleuteld).

## Mail

**Instellingen → "Verzendingen controleren" toont een mail.** De mail is waarschijnlijk verstuurd, maar het opslaan
lukte niet. Kijk in de *Verzonden*-map van die mailbox:
- Staat hij erin → **Is verstuurd** (de reeks gaat verder met de volgende stap).
- Staat hij er niet in → **Niet verstuurd: opnieuw** (gaat mee in de volgende run).

Het CRM verstuurt zo'n mail nooit vanzelf opnieuw: liever een keer handmatig kijken dan iemand twee keer mailen.

**Mailbox staat "op pauze" of toont een fout.**
- `invalid_grant` / "opnieuw koppelen": het Google-token is ingetrokken of verlopen. Instellingen → **Koppel Gmail**
  met hetzelfde adres. De pauzestand blijft zoals hij was; zet de mailbox daarna zelf weer aan.
- "Te veel bounces" (vangrail): controleer de lijst (alleen `verified` adressen), haal slechte adressen weg, zet de
  mailbox weer aan. De vangrail telt daarna opnieuw vanaf nul.

**Er gaat niets de deur uit.** Loop dit af:
1. Is het een werkdag tussen 8:30 en 17:30 (NL), en geen feestdag?
2. Is de inbox de laatste 40 minuten gelezen? (Instellingen, per mailbox "laatste sync".) Zo niet: de mail-cron
   draait niet of de mailbox heeft een fout.
3. Staan campagne én variant op actief, en de mailbox ook?
4. Zijn er inschrijvingen met een `next_send_at` in het verleden? (Campagnepagina.)
5. Daglimiet van de mailbox bereikt?

**Iemand heeft geantwoord maar kreeg toch nog een mail.** Kan alleen als de reply binnenkwam ná het laatste
inboxlezen en vóór het versturen (max 15 minuten). Check of de reply in hetzelfde Gmail-account binnenkwam als waar
het CRM mee verstuurt.

**Iemand wil niet meer gemaild worden.** Instellingen → Suppressielijst → e-mail of heel domein toevoegen. Lopende
reeksen van die persoon (of dat domein) stoppen meteen.

## Scans

**"Er loopt al een scan voor dit bedrijf".** Wacht op de uitslag (meestal 20–40 minuten). Na 24 uur zonder melding
verschijnt op de bedrijfspagina **Vrijgeven**: kijk eerst in Securitycheck of de scan vastliep, geef hem dan vrij en
start opnieuw. Komt de uitslag later alsnog, dan wordt die gewoon gekoppeld.

**"Op deze toestemming is al een gratis scan gedaan".** Klopt: één toestemming = één gratis scan. Een tweede scan kan
alleen als de aanvrager het formulier opnieuw invult (of als betaalde Vibe Check met een getekende opdracht).

**"De toestemming is ouder dan 30 dagen".** Vraag de aanvrager het formulier opnieuw in te vullen.

**"Securitycheck weigert de sleutel".** `SECURITYCHECK_SECRET` moet in beide Vercel-projecten dezelfde waarde hebben,
en na een wijziging moeten beide opnieuw gedeployd worden.

## Website-aanvragen

**Er komen geen aanvragen binnen.** Op blablabuild.com moet `CRM_WEBHOOK_SECRET` gelijk zijn aan
`WEBSITE_WEBHOOK_SECRET` (of `WEBHOOK_SECRET`) in het CRM. De website logt een geweigerde lead als `[crm] lead refused`.

## Sourcen

**Sourcen stopt halverwege ("tijd op").** Vercel stopt na 300 seconden. De voortgang is per pagina opgeslagen: klik
nog een keer en hij gaat verder.

**Lijstregel staat op "Zelfde bedrijf?".** Apollo vond alleen een bedrijf met een andere naam. Klik **Klopt** (dan
wordt het bij de volgende run binnengehaald) of **Verkeerd**.

## Cron handmatig draaien

Alleen met het cron-geheim:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://crm.blablabuild.com/api/cron/mail
```

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://crm.blablabuild.com/api/cron/sync?enroll=0"
```

`{"skipped":"vorige run loopt nog"}` betekent: er draait al een run; dat is goed.
