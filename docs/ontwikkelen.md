# Ontwikkelen

## Lokaal

```bash
npm ci
cp .env.example .env.local
npm run db:migrate
npm run dev
```

Een `DATABASE_URL` naar localhost gebruikt automatisch de `pg`-driver (anders Neon over HTTP). Zet minstens
`AUTH_SECRET`, `CRM_USER` en `CRM_PASSWORD` om in te kunnen loggen.

## Tests

```bash
npm test             # alles, één keer
npm run test:watch   # opnieuw bij elke wijziging
npm run check        # typecheck + lint + tests + build (doe dit voor je pusht)
```

- **Echte Postgres**: de tests maken bij de start een verse database `crm_test` aan (op de server uit
  `TEST_DATABASE_URL`, standaard `postgres://postgres@localhost:5499/postgres`) en draaien alle migraties. Voor elke
  test worden alle tabellen leeggemaakt. Zo testen we de echte SQL (locks, claims, on-conflict), niet een nabootsing.
- **Geen internet**: `fetch` is in elke test vervangen (`tests/support/fetch.ts`). Een onverwachte netwerkcall laat de
  test falen. Gmail wordt nagebootst door `tests/support/gmail.ts`; Claude via `vi.mock("@/lib/ai")`.
- **Apollo nooit echt aanroepen**: dat kost credits.
- **Nep-adressen**: gebruik `@crm.test` / `@acme.test`, nooit echte e-mailadressen.

Een Postgres starten zonder Docker (zoals in de ontwikkelomgeving):

```bash
B=/usr/lib/postgresql/16/bin
mkdir -p /var/tmp/pgtest && chown postgres /var/tmp/pgtest
su postgres -c "$B/initdb -D /var/tmp/pgtest -A trust"
su postgres -c "$B/pg_ctl -D /var/tmp/pgtest -o '-p 5499 -k /tmp' -l /var/tmp/pgtest/log start"
```

Met Docker:

```bash
docker run -d -p 5499:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16
```

### Wat er getest wordt

| Bestand | Wat |
| --- | --- |
| `tests/unit/*` | Losse logica: rollen, uitsluiten, signalen/tier, venster en feestdagen, quote-strippen, security.txt, domeinen |
| `tests/integration/auth.test.ts` | Elke server action vraagt een login; sessies vervallen; inlogrem; geen open redirect; cron/webhook-geheimen |
| `tests/integration/mail.test.ts` | Verzenden (claim, nooit dubbel, fouten, pauze, suppressie) en de inbox (reply, bounce, OOO, collega, Claude faalt) |
| `tests/integration/sequences.test.ts` | Inschrijven, LinkedIn-taken, reply- en boekingswebhooks |
| `tests/integration/inbound.test.ts` | Website-aanvragen, gratis scan (toestemming), Vibe Check-rapporten, zelfscan |
| `tests/integration/guardrails.test.ts` | Vangrails en het leerrapport |

## CI

`.github/workflows/ci.yml` draait bij elke push en pull request: typecheck, lint, tests (met een Postgres-service) en
build. Vercel deployt `main` automatisch; CI is de vangrail ervoor.

## Database

- Schema wijzigen in `src/db/schema.ts`, dan `npm run db:generate` en de nieuwe migratie in `drizzle/` meecommitten.
- Datamigratie nodig? `npx drizzle-kit generate --custom --name iets` en zelf SQL schrijven.
- Migraties draaien bij elke Vercel-build (`vercel-build`). Neon over HTTP kent geen interactieve transacties of
  sessie-locks: gebruik `withLock` (`src/lib/lock.ts`) of een conditionele `update … returning` als claim.

## Afspraken

- Elke server action begint met `await requireUser()` (de test faalt anders).
- Stoppen vóór alles: bij een reply of aanvraag eerst de reeks stoppen, dan pas Claude, Slack, taken.
- Alle tijden voor mensen in `Europe/Amsterdam`; de server draait in UTC (`src/lib/schedule.ts`).
- E-mailadressen en domeinen altijd via `normEmail` / `normDomain` (`src/lib/domain.ts`).
- Teksten in de app in gewoon Nederlands.
