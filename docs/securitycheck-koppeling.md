# Koppeling CRM ↔ Securitycheck

Securitycheck (`securitycheck-one.vercel.app`) is de scanner voor de betaalde Vibe Check, met de scankit-MCP in een Vercel Sandbox.
Het CRM praat niet met de MCP: het vraagt Securitycheck een scan te starten en krijgt het resultaat terug.
Alle scanlogica, scope, proxy en het bewijsspoor blijven in Securitycheck.

```
CRM  ── POST /api/crm/scans (domein, niveau, toestemming) ──►  Securitycheck ──► scankit (MCP) + verkenners
 ▲                                                                   │
 └────────── POST /api/webhooks/vibecheck (cijfer, kop, aantallen) ──┘
```

Het CRM laat de knop alleen zien als een bedrijf getekend heeft (fase Vibe check, Voorstel of Gewonnen),
vraagt de tekendatum, het niveau en een bevestiging, en stuurt dat mee als toestemmingsbewijs.

## Gedeeld geheim

Eén waarde, `SECURITYCHECK_SECRET`, in **beide** Vercel-projecten (`crm` en `securitycheck`), voor beide richtingen.
Maak hem één keer aan (bijv. `openssl rand -base64 32`) en zet hem in beide projecten. Niet via chat of mail delen.

## 1. Ingang in Securitycheck: `POST /api/crm/scans`

Verzoek van het CRM:

```http
POST /api/crm/scans
Authorization: Bearer <SECURITYCHECK_SECRET>
Content-Type: application/json

{
  "domain": "acme.nl",
  "level": 1,
  "crmCompanyId": "uuid",
  "callbackUrl": "https://crm-blablabuild.vercel.app/api/webhooks/vibecheck",
  "consent": {
    "text": "Opdracht voor de Vibe Check getekend op 2026-12-09 (offerte 41). De klant gaf toestemming voor niveau 1 (passief) op acme.nl. Gestart door kevin vanuit het CRM.",
    "at": "2026-12-10T10:00:00Z", "agreementDate": "2026-12-09", "agreementRef": "offerte 41", "approvedBy": "kevin", "source": "crm"
  }
}
```

Antwoord: `200` met `{ "runId": "...", "scanUrl": "https://securitycheck-one.vercel.app/scans/<runId>" }` (scanUrl optioneel).
Fout: `401` bij een verkeerde sleutel, `400` met `{ "error": "..." }` bij ongeldige invoer. Het CRM toont die tekst.

Voorstel voor `src/app/api/crm/scans/route.ts` (de proxy laat `/api/crm/` door zonder sessie, de route checkt zelf de sleutel):

```ts
import { timingSafeEqual } from 'node:crypto';
import { start } from 'workflow/api';
import { scanWorkflow } from '@/workflows/scan';
import { loadSettings, defaultModelId, byokForModels } from '@/lib/settings';

const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const ok = (a: string, b?: string) => !!b && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
  if (!ok(token, process.env.SECURITYCHECK_SECRET)) return new Response('unauthorized', { status: 401 });
  const b = await request.json().catch(() => null);
  const domain = String(b?.domain ?? '').toLowerCase();
  if (!DOMAIN.test(domain)) return Response.json({ error: 'ongeldig domein' }, { status: 400 });
  if (!b?.consent?.text || !b?.consent?.agreementDate) return Response.json({ error: 'toestemming ontbreekt' }, { status: 400 });
  const settings = await loadSettings();
  const models = [defaultModelId(settings)];
  const run = await start(scanWorkflow, [{
    domain, level: b.level === 2 ? 2 : 1, models,
    gatewayKey: settings.gatewayKey ?? undefined, byok: byokForModels(settings, models),
    consent: { text: b.consent.text, at: b.consent.at ?? new Date().toISOString() },
    crm: { companyId: b.crmCompanyId ?? null, callbackUrl: b.callbackUrl ?? null },
  }]);
  return Response.json({ runId: run.runId, scanUrl: `https://securitycheck-one.vercel.app/scans/${run.runId}` });
}
```

In `src/proxy.ts`: `'/api/crm/scans'` aan `OPEN` toevoegen. In `ScanInput` (scan-types.ts): `crm?: { companyId: string | null; callbackUrl: string | null }`.

## 2. Terugmelding: `POST /api/webhooks/vibecheck` op het CRM

In `src/workflows/scan.ts`, onder `saveScan`:

```ts
// Meldt de scan aan het CRM: cijfer, kop en aantallen, geen vondsten-details
async function notifyCrm(runId: string, input: ScanInput, report: Partial<Report> | null, error?: string) {
  'use step';
  const url = input.crm?.callbackUrl ?? process.env.CRM_WEBHOOK_URL;
  if (!url || !process.env.SECURITYCHECK_SECRET) return;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-webhook-secret': process.env.SECURITYCHECK_SECRET },
    body: JSON.stringify({
      runId, domain: input.domain, level: input.level, crmCompanyId: input.crm?.companyId ?? undefined,
      status: error ? 'failed' : 'done', error,
      grade: report?.grade ?? null, headline: report?.headline ?? null, counts: report?.counts ?? {},
      reportUrl: `https://securitycheck-one.vercel.app/scans/${runId}`, finishedAt: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`CRM ${res.status}`); // de step probeert het opnieuw
}
```

En in `scanWorkflow`:

```ts
    await saveScan(workflowRunId, result);
    await notifyCrm(workflowRunId, input, result.report as Partial<Report>);
    return result;
  } catch (e) {
    await notifyCrm(workflowRunId, input, null, (e as Error).message);
    throw e;
  } finally {
```

Voor scans die niet uit het CRM komen (formulier, Claude Code-sessie) kan dezelfde melding ook: zet dan `CRM_WEBHOOK_URL` = `https://crm-blablabuild.vercel.app/api/webhooks/vibecheck`.
Het CRM koppelt dan op domein. In `finishManualSession` (manual-session.ts) na `persistScan`, als gewone functie zonder `'use step'`.

## Wat het CRM doet met de melding

- `done`: rapport (cijfer, kop, aantallen, link) op het bedrijf, taken "rapport bespreken" en "hertest binnen 3 maanden", melding in #vibe-check.
- `failed`: taak "scan mislukt, kijk in Securitycheck" en een melding in #vibe-check.
- Dezelfde `runId` twee keer maakt geen dubbele taken.

## Testen

```bash
curl -X POST https://crm-blablabuild.vercel.app/api/webhooks/vibecheck \
  -H "Content-Type: application/json" -H "x-webhook-secret: $SECURITYCHECK_SECRET" \
  -d '{"runId":"test-1","domain":"blablabuild.com","level":1,"status":"done","grade":"C","headline":"Testmelding","counts":{"high":1}}'
```
