# Architecture

## Runtime shape

```
                         ┌────────────────────────────┐
   Browser ───────────►  │ apps/web (Next.js 16)      │
   HTTPS, cookies        │ App Router: UI + /api/v1   │
                         │ design ported from HTML    │
                         └───┬────────────┬───────────┘
                  Postgres   │            │  Redis (rate limits, OAuth selection)
                         ┌───▼────────────▼───────────┐
                         │ PostgreSQL (source truth)  │
                         │ outbox_events, posts, ...  │
                         └───────────┬────────────────┘
                                     │ transactional outbox
                         ┌───────────▼────────────────┐
                         │ apps/worker (BullMQ)       │
                         │ dispatcher · publisher     │
                         │ reconciler · analytics     │
                         └───────────┬────────────────┘
                                     │ documented HTTPS APIs
                         ┌───────────▼────────────────┐
                         │ Facebook · Instagram ·     │
                         │ TikTok · YouTube · LinkedIn│
                         └────────────────────────────┘
                         ImageKit.io private media + CDN
```

Two application processes (`web`, `worker`) plus PostgreSQL, Redis and ImageKit.io
media. No microservice sprawl. The Next.js server handles UI and HTTP; the
worker runs independently of any browser, so scheduled posts publish when nobody
has Postroom open.

## Monorepo packages

- `packages/shared` – DTOs, Zod request schemas, IANA timezone conversion, post
  state machine, RBAC capability matrix, platform capability table.
- `packages/database` – Prisma schema, SQL migration, seed.
- `packages/integrations` – `ProviderAdapter` contract, five provider adapters, HTTP
  error taxonomy, AES-GCM token cipher, test adapter.
- `apps/web` – Next.js App Router. `app/` holds the UI routes and `/api/v1`
  route handlers; `src/server/` holds authentication, authorization, validation,
  persistence, OAuth orchestration, media tickets, post lifecycle and analytics
  reads; `src/views/`, `src/components/` hold the ported UI.
- `apps/worker` – outbox dispatcher, publish processor, reconciler, analytics sync.

## Tenancy and authorization

- Every tenant object carries `workspaceId`; clients additionally carry `clientId`.
- `WorkspaceMember` assigns `ADMIN | MANAGER | EDITOR`. `ClientMember` grants a
  member access to specific clients.
- Admins see all workspace clients. Managers/Editors only assigned ones.
- `clientScope(auth)` scopes queries; `assertClientAccess(auth, clientId)` returns
  404 (not 403) for unassigned objects to avoid existence leaks.
- Role capabilities are enforced by `requireCapability()` in route handlers using
  the same matrix as the frontend, but the server is authoritative.
- The last admin cannot be demoted or removed.

## Authentication

- Argon2id password hashes (OWASP baseline parameters).
- Opaque 256-bit session tokens; only SHA-256 hashes are stored. HttpOnly, SameSite
  Lax cookie with a 30-day sliding expiry; revoked on logout, password reset, and
  rotated on new login.
- CSRF: a random token is returned at login, stored hashed on the session and set
  in a readable `pr_csrf` cookie. Unsafe requests must send `x-csrf-token` matching
  the cookie **and** the session hash. Login/register are rate-limited; the API
  never trusts client-supplied roles or tenant IDs.
- Invitations use single-use hashed tokens with expiry. Email verification and
  password reset use 6-digit one-time codes: only the SHA-256 hash is stored,
  codes expire after 10 minutes, lock after 5 failed attempts, are single-use,
  and are rate-limited per IP/email. Legacy link tokens are still accepted.

## Social OAuth

1. Authenticated Admin/Manager clicks Connect (or a client opens a secure link).
2. API creates a random single-use `OauthState` (hashed, 10 min), bound to
   workspace/client/provider/initiator, with a PKCE verifier (encrypted) where the
   provider supports it.
3. Browser goes to the provider's official authorization page.
4. Provider redirects to the exact registered callback with a code.
5. API atomically consumes the state (replay rejected), exchanges the code on the
   backend, discovers real accounts, and stores the token set encrypted in Redis
   for a 10-minute selection window (never in the URL or browser).
6. The user (or client link holder) confirms which discovered account(s) to
   connect. The API resolves account-level tokens (e.g. Facebook Page token),
   validates them, enforces one active account per provider per client except multiple YouTube channels per client, and stores
   `SocialAccount` + encrypted `OauthCredential`.
7. Reconnect repeats the flow; refresh happens in the worker under a database lock.

Tokens never leave the server. Provider-side revocation is attempted on
disconnect; failures are logged without blocking local revocation.

## Publishing engine

PostgreSQL is authoritative; Redis/BullMQ is only a delivery mechanism.

```
POST /posts ── tx ──► posts + post_targets + outbox_events
                                  │
                     dispatcher (FOR UPDATE SKIP LOCKED)
                                  │ deterministic jobId = outbox id
                                  ▼
                     BullMQ ──► worker
                                  │ atomic lease claim
                                  │ revision + cancellation checks
                                  │ token refresh (locked)
                                  │ adapter.publish()
                                  ▼
                  PUBLISHED | PROCESSING | AWAITING_USER_ACTION
                         │            │
                         │            └─ check job after backoff
                         └─ never retried
                  FAILED (terminal) | QUEUED (bounded backoff) | NEEDS_RECONCILIATION
```

Guarantees and limits:

- The outbox write and the post change commit atomically. A crashed dispatcher
  re-delivers; a duplicate job cannot double-publish because the lease claim is an
  atomic conditional `UPDATE`.
- If a worker dies mid-publish, the reconciler marks the target
  `NEEDS_RECONCILIATION` (result unknown) instead of retrying blindly.
- Permanent provider errors (auth, permission, validation) are not retried.
  Ambiguous network/5xx results require reconciliation. Rate limits and safe
  transient errors retry with exponential backoff and `Retry-After`, bounded by
  `maxAttempts`.
- Reconnecting does not silently retry old failures: retry requires explicit
  confirmation.
- Exactly-once remote publishing cannot be guaranteed where providers lack
  idempotency; the design minimizes duplicates and never claims otherwise.
- Aggregate status is derived: all published → `PUBLISHED`; some published and
  some failed → `PARTIAL`; in-flight → `PUBLISHING`; future queued → `SCHEDULED`.

Scheduling stores UTC. The composer converts the user's wall clock in the
client's IANA timezone (`Asia/Karachi` default); DST gaps are rejected and
overlaps resolve to the earlier instant.

## Media

- Private ImageKit.io files. Browser uploads never receive the ImageKit private key.
- Tenant-scoped ImageKit folders:
  `ws/{workspaceId}/clients/{clientId}/{date}`. Postgres stores the verified
  ImageKit `fileId`, not binary data or a remotely supplied URL.
- The API validates session, workspace, client assignment, original filename,
  declared MIME type, kind and size before issuing an upload ticket. The server
  receives ImageKit's `token`, short-lived `expire` timestamp and HMAC-SHA1
  `signature`, computed as `HMAC_SHA1(privateKey, token + expire)`.
- Browser upload is multipart POST to ImageKit with `publicKey`, `fileName`,
  `folder`, `token`, `expire`, `signature`, `useUniqueFileName`,
  `isPrivateFile`, `isPublished`, `overwriteFile`, and tenant-prefix checks.
- Completion calls ImageKit **Get file details** and verifies provider `fileId`,
  exact `size`, declared `mime`, image/video kind, tenant `filePath`, actual
  provider metadata, and magic-byte content sniffing. Safe processing and FFprobe
  metadata remain separate. Failed verification deletes the provider file.
- Downloads and provider pulls use short-lived signed ImageKit URLs (`ik-s`,
  `ik-t`; HMAC-SHA1 over `path + query + expiry`, excluding `ik-s`) after
  Postroom authorization. Downloads last 5 minutes; provider ingestion lasts
  1 hour.
- Providers that require verified domains (e.g. TikTok `PULL_FROM_URL`) need the
  ImageKit URL endpoint domain verified with the provider.

## Analytics

- The worker pulls metrics through adapters and stores snapshots in
  `account_metrics` with measurement time and source.
- The API never fabricates numbers: missing values are `null` and rendered as
  "Unavailable".
- Follower totals are sums of audience counts, not unique people.
- Daily unique reach is never summed to a period total. Period-unique reach is
  shown only if a provider supplies it.
- Engagement rate is defined as `post engagements ÷ impressions × 100`.
- Staleness is flagged when data is older than 3 days or the login is unhealthy.

## Frontend

Next.js App Router pages mirror the prototype: Overview, Calendar, Analytics, New
post, Clients, Client detail, Team, plus auth and connection pages. The global
post drawer is addressable via `?post=`. The "View as user" impersonation selector
from the prototype was removed. Story sharing is opt-in. The UI shows
`Not configured` for providers without credentials rather than a fake Connect
success. Page components live in `src/views` (Next reserves `pages/`) and are
client components using TanStack Query; `app/` files are thin route wrappers.

The Next server also serves the REST API from `app/api/v1/**/route.ts`, so the
browser talks to one origin (port 3100 locally): no CORS or dev proxy is needed.

## Error envelope

All API errors return
`{ statusCode, error, message, requestId }`. Request ids are also returned in the
`x-request-id` header for correlation with redacted server logs.
