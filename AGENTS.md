# AGENTS.md

Guidance for AI agents and humans working in this repository.

## What this is

Postroom is a multi-tenant social media management app for agencies. The original
design reference is `Postroom.html`; the working product is a pnpm monorepo with
one Next.js app (UI + API) and a separate publishing worker.

```
apps/web              Next.js 16 App Router: React UI + /api/v1 route handlers
                      app/     routes (pages and API)
                      src/views/     page components
                      src/components/  shell, drawer, UI primitives
                      src/context/   auth/toast providers
                      src/lib/       browser API client, formatting, nav shim
                      src/server/    env, Prisma/Redis, crypto, RBAC, services
apps/worker           BullMQ worker: outbox dispatcher, publisher, reconciler, analytics
packages/database     Prisma schema, migration, seed
packages/integrations Provider adapters + token encryption
packages/shared       DTOs, zod schemas, timezone helpers, post state machine, RBAC
infra/docker          Dockerfile used by docker-compose app profile
docs                  Architecture, provider setup, deployment
```

`src/views` is deliberately not called `src/pages`: Next.js reserves `pages/`
for the legacy Pages Router.

## Non-negotiable rules

1. **Never fake provider behavior.** Do not return "Connected", "Published" or
   analytics unless a provider call actually succeeded. Missing credentials must
   surface as "Not configured". No scraping, password collection, browser
   automation or undocumented endpoints.
2. **Never send social tokens to the browser.** `OauthCredential` is encrypted
   with AES-256-GCM (`TokenCipher`, versioned keys). Only server code decrypts it.
3. **Enforce tenancy and client assignment server-side** for every object ID:
   route handlers, uploads, analytics queries, worker jobs and callbacks. Hiding
   a button is not authorization. Use `clientScope()` / `assertClientAccess()` and
   `requireAuth()` / `requireCapability()`.
4. **PostgreSQL is the source of truth for publishing.** Queue intents go through
   `OutboxEvent` in the same transaction. The worker claims targets with leases;
   successful targets are never retried; ambiguous results become
   `NEEDS_RECONCILIATION` instead of a blind retry.
5. **Store UTC.** Convert user wall-clock times with `parseLocalDateTime` using the
   client's IANA timezone (DST gaps are rejected, overlaps resolve to the earlier
   instant). Never use the browser's local clock as the schedule.
6. **`PUBLISHING_TEST_ADAPTER=1` is refused in production.** The test adapter is
   clearly labeled and exists for local development/tests only.
7. **Do not log secrets.** No tokens, cookies, authorization headers or raw
   credential payloads in logs, errors, analytics or audit metadata.
8. **Local deletion is not remote deletion.** Never imply that cancelling or
   deleting in Postroom removes the post from the social network.
9. **Never let `next build` require runtime secrets.** Server singletons that need
   env (token cipher, S3, Redis) must be lazy.

## Commands

```bash
pnpm install
docker compose up -d postgres redis minio mailhog
cp .env.example .env
pnpm db:migrate
pnpm db:seed
pnpm build        # packages, worker, Next app
pnpm dev          # Next on :3100 + worker together
pnpm dev:web      # Next only
pnpm dev:worker   # worker only
```

Verification: `pnpm typecheck`, `pnpm test`, `pnpm test:e2e` (Playwright; needs
`pnpm dev:web` running and a Chrome/Edge channel).

Integration tests need local PostgreSQL and Redis. Defaults:
`postgresql://postgres:postgres@localhost:55432/postroom` and
`redis://localhost:56379`; override with `TEST_DATABASE_URL` / `TEST_REDIS_URL`.
The integration suite truncates the database it points at: never point it at
data you care about.

## Conventions

- TypeScript strict mode. Zod validates every request body/query in route handlers.
- UUIDs, timestamptz, foreign keys, tenant-scoped uniques and created/updated
  timestamps in Prisma.
- Route handlers stay thin (`route()` wrapper + `requireAuth`/`requireCapability`);
  services in `src/server/services` own authorization + invariants.
- Provider adapters implement `ProviderAdapter` in `packages/integrations` and
  share the error taxonomy (`ProviderError`).
- Raw SQL must use the real quoted identifiers (`"PostTarget"`, `"leaseExpiresAt"`).
- Update `docs/` and `IMPLEMENTATION_CHECKLIST.md` when behavior changes.
- Add a migration for every schema change; never edit an applied migration.
