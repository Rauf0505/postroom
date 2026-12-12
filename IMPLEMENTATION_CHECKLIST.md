# Implementation checklist

Status legend: DONE (implemented and verified), PARTIAL (implemented, limited
verification), BLOCKED (needs credentials/approval/infrastructure outside the repo).

## Foundation

- [x] DONE – Inspect prototype and specification; keep `Postroom.html` as reference.
- [x] DONE – pnpm TypeScript monorepo.
- [x] DONE – **Next.js 16 App Router as the single web app** (UI + `/api/v1`
      route handlers); NestJS removed.
- [x] DONE – Separate BullMQ worker (scheduled publishing cannot live in Next).
- [x] DONE – Environment validation with zod (`apps/web/src/server/env.ts`,
      `apps/worker/src/env.ts`); secrets read lazily so builds need none.
- [x] DONE – Docker Compose infra: PostgreSQL, Redis (AOF), MailHog (+ app profile).
- [x] DONE – Prisma schema for all specified tables + migration `init`.
- [x] DONE – Auth: register/login/logout/me, Argon2id, server sessions, CSRF,
      rate limits, 6-digit OTP email verification and password reset (hashed,
      expiring, attempt-limited) with link fallback, branded HTML emails.
- [x] DONE – RBAC matrix, workspace/client membership, last-admin protection.
- [x] DONE – Tenant isolation verified by route-handler integration tests.

## Core application

- [x] DONE – Client CRUD/archive, team invitations (one-time, expiring) and acceptance.
- [x] DONE – Dashboard, calendar, analytics, clients, client details, team pages.
- [x] DONE – Composer: platform capability validation, per-target selection, story opt-in.
- [x] DONE – Media upload tickets (ImageKit signed multipart uploads), completion verification, magic-byte sniffing.
- [x] PARTIAL – Media flow implemented; needs ImageKit configured and a live upload test.
- [x] DONE – Post drawer with per-target errors, retry, cancel, publish now, draft delete.
- [x] DONE – Notifications and audit log endpoints.

## Publishing engine

- [x] DONE – Transactional outbox written with post/target changes.
- [x] DONE – Dispatcher with `FOR UPDATE SKIP LOCKED` and deterministic job ids.
- [x] DONE – BullMQ worker, atomic lease claims, revision/cancellation checks.
- [x] DONE – Retry policy: permanent vs retryable vs ambiguous; bounded backoff.
- [x] DONE – Reconciler: expired leases, async processing polls, missed jobs, token health.
- [x] DONE – Partial aggregate status and per-target retry.
- [x] DONE – Worker integration tests: success/duplicate, ambiguous, permanent,
      processing, partial, cancellation race, outbox dispatch (13 tests).
- [x] DONE – Live worker smoke test published a target through BullMQ with the TEST adapter.

## Social providers

- [x] DONE – Adapter contract + registry; missing credentials fail safely.
- [x] DONE – Facebook Pages, Instagram professional, TikTok, YouTube and LinkedIn adapters.
- [x] DONE – Token encryption, locked refresh, revocation, reconnect.
- [x] DONE – YouTube periodic token health uses provider checks + atomic refresh;
      transient failures preserve connections, omitted refresh tokens are retained,
      `uploadStatus=processed` gates publishing, HTTP 401 retries once after refresh,
      reconnect preserves refresh credentials, + multiple YouTube channels per client.
- [x] DONE – Secure client connection links (hashed one-time tokens, expiry, revoke).
- [x] DONE – Complete current provider setup guide with exact callbacks, scopes,
      environment, account types, restrictions, review and testing:
      `docs/connect-all-platforms.md`.
- [x] DONE – Facebook Graph `v26.0`, LinkedIn `202611`, current LinkedIn
      Images/Videos/Posts APIs, accurate PKCE and Google offline consent setup.
- [ ] BLOCKED – Live Facebook/Instagram OAuth + publish + analytics (Meta app, review, accounts).
- [ ] BLOCKED – Live TikTok OAuth + post audit.
- [ ] BLOCKED – Live YouTube OAuth + upload quota/verification.
- [ ] BLOCKED – Live LinkedIn OAuth + approved products.
  Official scope/version checks were re-run; live credentials are still required
  (`docs/connect-all-platforms.md`, `docs/api-setup.md`).

## Production readiness

- [x] DONE – Security headers (Next config), same-origin cookies, CSRF, zod validation, audit logs.
- [x] DONE – Redacted structured logs, request ids, health/readiness endpoints.
- [x] DONE – Playwright critical path against the Next server (register → client → team → sign out → sign in).
- [x] DONE – API integration suite on Next route handlers (tenant isolation, RBAC,
      posts, invitations, password reset).
- [x] DONE – README, AGENTS.md, architecture, provider setup, deployment docs.
- [x] DONE – `next build` production build; no runtime secrets required at build.
- [x] PARTIAL – FFprobe server-side metadata not executed yet; uploads store
      client-supplied dimensions after server-side type/size checks.
- [x] PARTIAL – Per-provider rate limiting relies on worker concurrency and
      `Retry-After`; a dedicated provider limiter is future work.
- [x] PARTIAL – Docker app profile authored but not built in this environment.
- [x] PARTIAL – React 18 works but is deprecated on Next 16; upgrade to React 19
      before Next 17.
- [ ] BLOCKED – Production hosting, domain, TLS, managed Postgres/Redis/ImageKit.
- [ ] BLOCKED – Provider app reviews and business verification.
- [x] DONE – SMTP configured (Hostinger `smtp.hostinger.com:465`, sender
      `no-reply@nexveins.com`); MailHog still used for local dev.

## Verification commands run

```bash
pnpm typecheck                          # all workspaces pass
pnpm test                               # 41 passed (shared 21, web 7, worker 13)
pnpm --filter @postroom/web test:e2e     # 1 Playwright critical path passed
pnpm --filter @postroom/web build        # Next production build passed
pnpm build                              # packages + worker + Next build
```
