# Deployment

## Topology

Run two long-lived processes plus managed stateful services:

| Component | Notes |
| --- | --- |
| `web` | Next.js server (`next start`, port 3100); serves the UI and `/api/v1`; public HTTPS for OAuth callbacks |
| `worker` | Always on, separate process; no public port |
| PostgreSQL | Managed or self-hosted; backups and point-in-time recovery |
| Redis | Durable (AOF/appendonly) because BullMQ uses it for job delivery |
| Object storage | ImageKit.io private storage + CDN; retention and cache purging |

Never expose PostgreSQL or Redis publicly. The Next server and worker only need
outbound access to providers and storage.

## Environment

Copy `.env.example` and fill values from a secret manager (never commit `.env`).
Required to start:

- `DATABASE_URL`, `REDIS_URL`
- `SESSION_SECRET` (32+ random bytes), `TOKEN_ENCRYPTION_KEY` (base64 32 bytes)
- `APP_BASE_URL`, `API_BASE_URL`

Optional at boot, required for the related feature:

- `IMAGEKIT_*` for media
- `SMTP_*` for invitation/reset email (production refuses to silently skip mail)
- provider credentials for OAuth (otherwise "Not configured")

Set `COOKIE_SECURE=true`, `TRUST_PROXY=true` behind a TLS proxy, and
`NODE_ENV=production`. The test publishing adapter is rejected in production.

## Database migrations

```bash
pnpm install --frozen-lockfile
pnpm --filter @postroom/database generate
pnpm db:deploy          # prisma migrate deploy (never migrate dev in production)
```

Run migrations as a release step before starting the new web/worker version. Keep
migrations backward compatible during rolling deploys.

## Build and run

```bash
pnpm --filter @postroom/shared build
pnpm --filter @postroom/database build
pnpm --filter @postroom/integrations build
pnpm --filter @postroom/worker build
pnpm --filter @postroom/web build

pnpm --filter @postroom/web start   # Next.js UI + API on :3100
node apps/worker/dist/main.js       # worker (separate host/process)
```

The Next server requires the runtime environment variables above; the production
build itself does not (server singletons read secrets lazily).

Docker Compose includes an optional app profile
(`docker compose --profile apps up --build`) using `infra/docker/Dockerfile`.
The app profile was authored but not built in the implementation environment;
treat it as a starting point and validate it in your own CI.

## OAuth callbacks

Register exact production URLs with each provider:

```
https://app.your-domain.com/api/v1/oauth/facebook/callback
https://app.your-domain.com/api/v1/oauth/instagram/callback
https://app.your-domain.com/api/v1/oauth/tiktok/callback
https://app.your-domain.com/api/v1/oauth/youtube/callback
https://app.your-domain.com/api/v1/oauth/linkedin/callback
```

`APP_BASE_URL` must be the public web origin and `API_BASE_URL` the public API
origin. CORS allows only `APP_BASE_URL` with credentials.

## Backups and restore

- PostgreSQL: daily full backups + WAL/PITR if available. Encrypt backups.
- Object storage: versioning or lifecycle-protected bucket for media.
- Redis: not a source of truth for posts, but queued intents are re-created from
  the outbox after an outage; durable Redis avoids delays.

Restore drill (documented, must be rehearsed):

```bash
# restore into a fresh database
pg_restore --clean --if-exists -d "$DATABASE_URL" backup.dump
pnpm db:deploy
# verify row counts and then point web/worker at it
```


## Vercel (web) + always-on worker

Vercel can host the Next.js UI/API; it cannot run `apps/worker`, which is a
separate long-lived BullMQ process. Scheduled posts still require a worker host.

### Vercel project settings

1. Push this repository to GitHub.
2. In Vercel choose **Import Project** → this repo.
3. Set **Root Directory** to `apps/web`.
4. Framework preset: **Next.js**. `apps/web/vercel.json` sets install/build
   commands; the build runs the repo-root `pnpm build`, which builds shared
   packages and the Next app.
5. Set these environment variables (Production, and Preview if testing):

```text
NODE_ENV=production
APP_BASE_URL=https://postroom-nu.vercel.app
API_BASE_URL=https://postroom-nu.vercel.app
COOKIE_SECURE=true
TRUST_PROXY=true
DATABASE_URL=...
DIRECT_URL=...
REDIS_URL=...
SESSION_SECRET=...
TOKEN_ENCRYPTION_KEY=...
TOKEN_ENCRYPTION_KEY_VERSION=1
IMAGEKIT_URL_ENDPOINT=https://ik.imagekit.io/your_imagekit_id
IMAGEKIT_PUBLIC_KEY=...
IMAGEKIT_PRIVATE_KEY=...
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_USER=no-reply@nexveins.com
SMTP_PASSWORD=<hostinger-app-password>
SMTP_FROM=Postroom <no-reply@nexveins.com>
SMTP_SECURE=true
PUBLISHING_TEST_ADAPTER=0
META_APP_ID=...
META_APP_SECRET=...
META_REDIRECT_URI=https://postroom.vercel.app/api/v1/oauth/facebook/callback
INSTAGRAM_CLIENT_ID=...
INSTAGRAM_CLIENT_SECRET=...
INSTAGRAM_REDIRECT_URI=https://postroom.vercel.app/api/v1/oauth/instagram/callback
TIKTOK_CLIENT_KEY=...
TIKTOK_CLIENT_SECRET=...
TIKTOK_REDIRECT_URI=https://postroom.vercel.app/api/v1/oauth/tiktok/callback
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=https://postroom-nu.vercel.app/api/v1/oauth/youtube/callback
LINKEDIN_CLIENT_ID=...
LINKEDIN_CLIENT_SECRET=...
LINKEDIN_REDIRECT_URI=https://postroom.vercel.app/api/v1/oauth/linkedin/callback
```

Replace `postroom-nu.vercel.app` with the actual Vercel URL or custom domain. All
provider callbacks in the platform dashboards must match `*_REDIRECT_URI`
exactly.

### Apply migrations

```bash
pnpm install --frozen-lockfile
pnpm db:deploy
```

Run this once per release against production `DATABASE_URL`, separately from
Vercel’s build. Back up first.

### Worker on an always-on host

Deploy `apps/worker` separately on Railway, Render, Fly.io, a VPS, or another
Node host that stays running. Give it the **same** `DATABASE_URL`, `REDIS_URL`,
`TOKEN_ENCRYPTION_KEY`, `TOKEN_ENCRYPTION_KEY_VERSION`, provider keys and `IMAGEKIT_*`
values. It does not need a public port. Production storage URLs must work for
provider ingestion, including any verified media domain required by TikTok.

## Key rotation

`TOKEN_ENCRYPTION_KEY` is versioned. To rotate:

1. Generate a new 32-byte key; set `TOKEN_ENCRYPTION_KEY_PREVIOUS` to the old key,
   `TOKEN_ENCRYPTION_KEY_PREVIOUS_VERSION` to the old version, and
   `TOKEN_ENCRYPTION_KEY`/`TOKEN_ENCRYPTION_KEY_VERSION` to the new pair.
2. Deploy API and worker together. They can decrypt old versions and encrypt new.
3. Run a re-encryption pass (decrypt with the old version, re-store with the new)
   before removing the previous key. A rotation script is not included yet; until
   it exists, keep the previous key configured.

## Monitoring and operations

- Liveness: `GET /api/v1/health`; readiness: `GET /api/v1/health/ready` (DB+Redis).
- Alert on: readiness failures, worker restarts, outbox backlog (`OutboxEvent`
  PENDING older than a few minutes), BullMQ failed jobs, targets stuck in
  `UPLOADING` with expired leases, token expirations, provider error rates.
- Logs are structured JSON with secret redaction. Keep the `x-request-id` for
  correlation.
- Scale workers horizontally; leases prevent duplicate publishing. Provider rate
  limits may require lowering `WORKER_CONCURRENCY` per deployment.

## Retention and privacy

- Audit logs, publish attempts and metrics are retained per your policy; implement
  deletion requests across Postgres and object storage.
- Disconnecting an account revokes local credentials and attempts provider-side
  revocation; published posts on the social network are not deleted.
- Publish a privacy policy, terms and data-deletion contact before submitting
  provider apps for review.

## Security checklist before launch

- [ ] HTTPS everywhere, secure cookies, strict CORS.
- [ ] Unique secrets per environment; no default keys.
- [ ] Postgres/Redis not publicly reachable; storage bucket private.
- [ ] Migrations applied; backups + restore rehearsed.
- [ ] Provider apps approved; redirect URIs exact; scopes minimal.
- [ ] Test adapter disabled; demo seed not present in production.
- [ ] Rate limits and monitoring verified.
- [ ] Legal pages and data-deletion path published.
