import { afterEach, beforeEach, vi } from "vitest";
import "./next";
import { testDatabaseUrl } from "./env";
import { resetDb } from "./db";

// Vaste, nep-geheimen: tests raken nooit echte sleutels.
Object.assign(process.env, {
  DATABASE_URL: testDatabaseUrl(), DB_DRIVER: "pg",
  AUTH_SECRET: "test-auth-secret-0123456789abcdef", CRON_SECRET: "test-cron", WEBHOOK_SECRET: "test-webhook",
  SECURITYCHECK_SECRET: "test-securitycheck", APP_URL: "https://crm.test",
  CRM_USER: "tester", CRM_PASSWORD: "geheim",
});
for (const k of ["ANTHROPIC_API_KEY", "APOLLO_KEY", "SLACK_WEBHOOK_ACQUISITIE", "SLACK_WEBHOOK_VIBECHECK", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "CRM_USERS"]) delete process.env[k];

beforeEach(async () => { await resetDb(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
