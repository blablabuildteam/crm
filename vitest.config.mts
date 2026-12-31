import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Tests draaien tegen een echte Postgres (geen mocks voor SQL): standaard localhost:5499, of TEST_DATABASE_URL.
 * Externe diensten (Gmail, Apollo, Claude, Slack, Securitycheck, DNS) worden altijd nagebootst: een test kan nooit
 * een echte mail versturen, Apollo-credits verbruiken of een domein scannen.
 */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    globalSetup: ["tests/support/global-setup.ts"],
    setupFiles: ["tests/support/setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    include: ["tests/**/*.test.ts"],
  },
});
