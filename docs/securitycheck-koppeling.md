# Koppeling Securitycheck → CRM

Securitycheck (`securitycheck-one.vercel.app`) is de interne scanner voor de betaalde Vibe Check, met de scankit-MCP in een Vercel Sandbox.
De MCP-server zelf zit in `scankit/` in de securitycheck-repo en wordt niet mee gedeployd (`.vercelignore`).
Het CRM praat niet met de MCP en start nooit zelf een scan: scannen mag pas na een getekende opdracht.

Wat de koppeling doet: als een scan klaar is, stuurt Securitycheck een korte melding naar het CRM.
Het CRM koppelt het rapport op domein aan het bedrijf, zet twee taken klaar (rapport bespreken, hertest binnen 3 maanden) en meldt het in #vibe-check.
Er gaan geen vondsten-details mee, alleen cijfer, kop en aantallen: het bewijsspoor blijft in Securitycheck.

## In Securitycheck (één keer)

1. Twee env vars in het Vercel-project `securitycheck`:
   - `CRM_WEBHOOK_URL` = `https://crm-blablabuild.vercel.app/api/webhooks/vibecheck`
   - `CRM_WEBHOOK_SECRET` = dezelfde waarde als `WEBHOOK_SECRET` in het CRM-project
2. In `src/workflows/scan.ts`, onder `saveScan`:

```ts
// Meldt de afgeronde scan aan het CRM (cijfer, kop en aantallen; geen vondsten-details)
async function notifyCrm(runId: string, result: ScanResult) {
  'use step';
  const url = process.env.CRM_WEBHOOK_URL;
  if (!url || !process.env.CRM_WEBHOOK_SECRET) return;
  const r = result.report as Partial<Report>;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-webhook-secret': process.env.CRM_WEBHOOK_SECRET },
    body: JSON.stringify({
      runId, domain: result.input.domain, level: result.input.level, status: 'done',
      grade: r.grade ?? null, headline: r.headline ?? null, counts: r.counts ?? {},
      reportUrl: `https://securitycheck-one.vercel.app/scans/${runId}`, finishedAt: new Date().toISOString(),
    }),
  });
  if (!res.ok) throw new Error(`CRM ${res.status}`); // de step probeert het opnieuw
}
```

   en in `scanWorkflow` direct na `await saveScan(workflowRunId, result);`:

```ts
    await notifyCrm(workflowRunId, result);
```

   Voor handmatige sessies (Claude Code op de scankit) hetzelfde aanroepen in `finishManualSession` in `src/lib/manual-session.ts`, na `persistScan` (dan zonder `'use step'`, als gewone functie).

## Testen

```bash
curl -X POST https://crm-blablabuild.vercel.app/api/webhooks/vibecheck \
  -H "Content-Type: application/json" -H "x-webhook-secret: $WEBHOOK_SECRET" \
  -d '{"runId":"test-1","domain":"blablabuild.com","level":1,"grade":"C","headline":"Testmelding","counts":{"high":1,"medium":2}}'
```

Dezelfde `runId` twee keer sturen maakt geen dubbele taken.
