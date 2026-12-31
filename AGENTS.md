<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project

- Next.js 16 (App Router, `src/proxy.ts` i.p.v. middleware), Drizzle + Neon Postgres, Apollo REST (`src/lib/apollo.ts`), Claude (`src/lib/ai.ts`), Slack incoming webhooks.
- Na schemawijziging: `npm run db:generate` en de nieuwe migratie committen.
- Controleren: `npm run check` (typecheck + lint + tests + build). Tests: `npm test`, tegen een echte Postgres (`TEST_DATABASE_URL`), zie `docs/ontwikkelen.md`.
- Elke server action in `src/app/(app)/actions.ts` begint met `await requireUser()` (een test dwingt dit af).
- Architectuur en afspraken: `docs/architectuur.md`; als er iets misgaat: `docs/runbook.md`.
