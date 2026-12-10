import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import * as apollo from "@/lib/apollo";
import { Card, Table, Button, Field } from "@/components/ui";
import { addSuppression } from "../actions";

export const dynamic = "force-dynamic";

const ENV = ["DATABASE_URL", "APOLLO_API_KEY", "APOLLO_EMAIL_ACCOUNT_ID", "APOLLO_OPENER_FIELD_ID", "ANTHROPIC_API_KEY", "SLACK_WEBHOOK_ACQUISITIE", "SLACK_WEBHOOK_VIBECHECK", "CRON_SECRET", "WEBHOOK_SECRET", "CRM_USER", "CRM_PASSWORD", "APP_URL"];

async function safe<T>(fn: () => Promise<T>): Promise<T | string> {
  try { return await fn(); } catch (e) { return e instanceof Error ? e.message : String(e); }
}

export default async function Settings() {
  const [seqs, accounts, fields] = await Promise.all([safe(apollo.listSequences), safe(apollo.listEmailAccounts), safe(apollo.listCustomFields)]);
  const supp = await db().select().from(schema.suppressions).orderBy(desc(schema.suppressions.createdAt)).limit(100);
  return (
    <>
      <h1 className="text-2xl font-semibold">Instellingen</h1>
      <Card title="Configuratie">
        <Table head={["Variabele", "Gezet"]} rows={ENV.map((k) => [<code key="k">{k}</code>, process.env[k] ? "✅" : "❌"])} />
      </Card>
      <div className="grid gap-6 md:grid-cols-3">
        <Card title="Apollo sequences (→ variant)">
          {typeof seqs === "string" ? <p className="text-sm text-red-600">{seqs}</p> :
            <Table head={["Naam", "ID"]} rows={seqs.map((s) => [s.name, <code key="i" className="text-xs">{s.id}</code>])} />}
        </Card>
        <Card title="Afzender-mailboxen (→ APOLLO_EMAIL_ACCOUNT_ID)">
          {typeof accounts === "string" ? <p className="text-sm text-red-600">{accounts}</p> :
            <Table head={["E-mail", "ID"]} rows={accounts.map((a) => [a.email, <code key="i" className="text-xs">{a.id}</code>])} />}
        </Card>
        <Card title="Custom fields (→ APOLLO_OPENER_FIELD_ID)">
          {typeof fields === "string" ? <p className="text-sm text-red-600">{fields}</p> :
            <Table head={["Naam", "ID"]} rows={fields.map((f) => [f.name, <code key="i" className="text-xs">{f.id}</code>])} />}
        </Card>
      </div>
      <Card title="Suppressielijst (nooit mailen)">
        <form action={addSuppression} className="mb-4 flex items-end gap-2"><div className="flex-1"><Field label="E-mail of domein (bv. klanten, partners, concurrenten)" name="value" /></div><Button>Toevoegen</Button></form>
        <Table head={["E-mail", "Domein", "Reden", "Sinds"]} rows={supp.map((s) => [s.email ?? "–", s.domain ?? "–", s.reason, s.createdAt.toLocaleDateString("nl-NL")])} />
      </Card>
    </>
  );
}
