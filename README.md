# Postroom

Multi-client social media management for agencies, built from the
`Postroom.html` prototype. The whole web product is **one Next.js app**
(App Router): React UI plus the `/api/v1` REST API in route handlers.
Scheduled publishing runs in a separate BullMQ worker process.

The design (layout, colors, light/dark themes, responsive sidebar/tab bar) was
preserved when the prototype was ported to React.

## Stack

| Layer | Choice |
| --- | --- |
| App | Next.js 16 (App Router, Node runtime) — UI + REST API |
| UI | React 18, TanStack Query |
| Database | PostgreSQL + Prisma |
| Queue | Redis + BullMQ, transactional outbox (separate worker) |
| Media | Private ImageKit.io storage + CDN; provider receives short-lived signed URLs |
| Auth | Server-side sessions, Argon2id, HttpOnly cookies, CSRF double submit |
| Tokens | AES-256-GCM with versioned keys |

## Repository layout

```
apps/web              Next.js app: app/ (pages + /api/v1 route handlers), src/
apps/worker           BullMQ worker + outbox dispatcher + reconciler + analytics
packages/database     Prisma schema, migration, seed
packages/integrations Provider adapters, token cipher
packages/shared       DTOs, schemas, timezone, state machine, RBAC matrix
docs                  Architecture, provider setup, deployment
infra/docker          Dockerfile for the optional app profile
Postroom.html         Original design reference
POSTROOM_BUILD_SPEC.md Specification
```

Inside `apps/web`:

```
app/                  Next routes: pages + app/api/v1/**/route.ts
src/views/            Ported page components ("pages" name is reserved by Next)
src/components/       Shell, post drawer, UI primitives
src/context/          Auth and toast providers
src/lib/              API client, formatting, navigation shim
src/server/           Server-side services, auth/CSRF, RBAC, OAuth, media, posts,
                      analytics, Prisma/Redis singletons
```

## Quick start (local)

Prerequisites: Node 20+, pnpm 10, Docker.

```bash
pnpm install
docker compose up -d postgres redis mailhog
cp .env.example .env
# generate real local secrets:
#   openssl rand -base64 32   -> TOKEN_ENCRYPTION_KEY
#   openssl rand -hex 32     -> SESSION_SECRET
pnpm db:migrate
pnpm db:seed
pnpm build        # builds packages, worker and the Next app
pnpm dev          # Next on :3100 + worker (one command)
```

Open **http://localhost:3100** (Next serves the UI and API from one origin on
port 3100; port 3000 is left free).

Demo login after seeding (password `DemoPassword123`):

- `admin@demo.postroom.local` (Admin)
- `manager@demo.postroom.local` (Manager)
- `editor@demo.postroom.local` (Editor)

The demo workspace is named **Postroom Demo Agency (sample data)** and its metric
snapshots use the source `demo_seed`. Seeding deletes and recreates only that
workspace.

Individual processes: `pnpm dev:web`, `pnpm dev:worker`.

### Local only: test publishing adapter

`PUBLISHING_TEST_ADAPTER=1` swaps provider adapters for an explicitly labeled
TEST adapter (no network). It is refused when `NODE_ENV=production` and never
claims a real platform connection.

## Verification

| Command | Result |
| --- | --- |
| `pnpm typecheck` | passes (shared, integrations, database, worker, web) |
| `pnpm test` | 41 passed: shared 21, web 7 (API integration + smoke), worker 13 |
| `pnpm --filter @postroom/web test:e2e` | 1 Playwright critical path passed |
| `pnpm build` | packages, worker and Next production build |

Integration tests require local Postgres/Redis and truncate the database they
point at. See `AGENTS.md` for the defaults.

## Provider readiness

The adapters are implemented against documented provider APIs, but **no live
social account was connected or published to** in this environment.

| Provider | Adapter | Live OAuth/publish/analytics |
| --- | --- | --- |
| Facebook Pages | implemented | BLOCKED: Meta app + App Review |
| Instagram professional | implemented | BLOCKED: Meta app + eligible account |
| TikTok | implemented | BLOCKED: TikTok app + audit for direct posting |
| YouTube | implemented | BLOCKED: Google Cloud project + verification |
| LinkedIn | implemented | BLOCKED: LinkedIn app + approved products |

Missing credentials make the provider report **Not configured**; nothing is
faked. **Complete provider-by-provider setup:** `docs/connect-all-platforms.md`.
Concise adapter reference: `docs/api-setup.md`.

## What works now

- Registration/sign-in, sessions, CSRF, Argon2id, password reset, email
  verification, rate limits, invitations with roles and client access.
- Admin/Manager/Editor RBAC enforced on the server, client assignment,
  last-admin protection, tenant isolation (covered by integration tests).
- Client CRUD/archive, team management, dashboard, calendar, analytics.
- OAuth start/callback/account selection for five providers (real redirects and
  backend token exchange; provider credentials required).
- Composer with presigned media uploads, server-side capability validation,
  draft/schedule/publish, timezone conversion, per-target records.
- Durable publishing: outbox, dispatcher, leased worker, retries with backoff,
  terminal vs ambiguous failures, reconciliation, partial success, per-target retry.
- Token encryption, refresh with a database lock, revocation, reconnect.
- Audit log, notifications, health/readiness endpoints.

## Known limitations

- Live provider tests are blocked (no credentials/approved apps here). Exact
  scopes and API versions must be re-verified when credentials are added.
- Media uploads need ImageKit configured; FFprobe metadata is not executed
  server-side yet (client-supplied dimensions are stored as hints after verified
  type/size checks).
- Analytics depends on provider metrics; period-unique reach is shown only when
  supplied. Daily unique reach is never summed into a period total.
- Per-provider rate limiting uses worker concurrency + `Retry-After`; a dedicated
  per-provider limiter is future work.
- No linter is configured; typecheck, unit, integration and browser tests are.
- React 18 works on Next 16 but is deprecated; upgrade to React 19 before Next 17.
- The Docker app profile was authored but not built in this environment.
