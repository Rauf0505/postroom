# **Postroom — Full-stack development plan**

I've reviewed your uploaded `Postroom.html`. Your frontend is already a functional interactive prototype of an agency-focused social media management platform, similar to Metricool but organized around managing multiple clients and team members.

The next step is to convert it into a real, production-ready application rather than rebuilding the design from scratch.

## **1. Current frontend assessment**

Your frontend already contains the following modules:

| Module                       | Frontend              | Backend                   |
| ---------------------------- | --------------------- | ------------------------- |
| Overview dashboard           | Implemented           | Required                  |
| Content calendar             | Implemented           | Required                  |
| Post composer                | Implemented           | Required                  |
| Media uploads                | Local preview         | Required                  |
| Instant publishing           | Simulated             | Required                  |
| Scheduled publishing         | Simulated             | Required                  |
| Client management            | Implemented           | Required                  |
| Social account connection    | Simulated             | OAuth required            |
| Account reconnection         | Simulated             | Token management required |
| Team management              | Implemented           | Required                  |
| Admin, Manager, Editor roles | Simulated             | Server-side RBAC required |
| Analytics                    | Generated sample data | Real APIs required        |
| Failed post retry            | Simulated             | Job queue required        |
| Light/dark mode              | Implemented           | Mostly frontend           |

Your existing code uses JavaScript arrays for storing clients, users and posts. It also uses `setTimeout()` to simulate publishing, a hardcoded current date, and generated statistics for analytics. The social account connection buttons currently simulate authorization rather than actually connecting to social networks.

These are the parts OpenCode needs to replace with real functionality.

## **2. Recommended technology stack**

Since Postroom involves OAuth, background processing, scheduling, media uploads, analytics and multiple users, I recommend a TypeScript-based modular architecture.

[File:React-icon.svg - Wikimedia Commons](https://images.openai.com/static-rsc-4/tjuq8CSZsQxTIdZtFonmGxDMC9ab1kuxbAMTay7xUOjRnFzy6g3DFGnUmpXhbemPkyGR0_vElHKNIctox1iYcGqay3smAf4wC32agNSKIrsOtt8AiamAsaeUtHPTJ31PQ8fxzKCF2EoPNk1sxzHFAlF7n9f5TlmeZ-h4QMBDzyY?purpose=inline)

**React + Vite**

Frontend

[File:NestJS.svg - Wikimedia Commons](https://images.openai.com/static-rsc-4/nuItvKnIh-rS2vS-QIo6u5shdBt0_bP0op79uuVQses-dtLtHDjmXe5vfKVVwZG6s3G1EBpoYIwlnAeLXC-tjgagShKe4U-HqvFmCQkbfSFUBrVKXCL1WjhGTBSfb1Xbj7Xy1us_bpe9ngIkUgbMrv12Gx5TAWttzEzzQpzDt-k?purpose=inline)

**NestJS**

Backend REST API

[File:Postgresql elephant.svg - Wikimedia Commons](https://images.openai.com/static-rsc-4/uytvgyqphcI77ahNOXqLViqsssZnvIS76XkynqmHgqj0mO-RZO1xg69qhYE7ZtSo9ooflJm4yrM9gVMmgRplcQY9Wa-AMj1gqxR5mFRpLdOfq50O2mAnuk1M6pSXCuKo3dcNLc8A98y4ELY5tM5BFgTqdvTi9fE8exb8PrRtT0E?purpose=inline)

**PostgreSQL**

Primary database

[Deno Deploy](https://images.openai.com/static-rsc-4/Hr7nDp4ev4YSm2QymeDHjcvR4WVO24V58SkBTM4vety9qV-7bSbLM0FnzHQYTiVPzNes9afSEkeet_77oxQbyFKInorCbCHKoNs5ONtCh8z5089juVfraM4ZIImktgPkoAEu6HYQ2CmEfeS_H53T4lrZeMA8VDVXCjV-fI8EbNA?purpose=inline)

**Prisma**

Database ORM

[Redis Logo PNG Vector (SVG) Free Download](https://images.openai.com/static-rsc-4/epIZvTJqrn11fZoyLAql3XQvzvr05WTs4k_hS-9tdnMQyi9Nak_EpGx1d16Qeud3z3mmGKrPzkfB8l4M10kTA8OEXwDm6CtTKKvBDOawlkZbKJwF8Jjm3IiHXcBUIohDPkufesDQyxMCNKXpFH79YSUkxtDVtdaR-HKvPqdpBXw?purpose=inline)

**Redis + BullMQ**

Background job processing

[Cloudflare - Credly](https://images.openai.com/static-rsc-4/c59owLvYDFxhZwUZVJ86M21fDiAhpgSEWo6J4WeeK0sA1DKpUWlPIP-xinFXDVKQZRgcW0cHtogZnHSGf0q6M_UddqdfsGVAtUNoP-a93zWwQsjg-aMVTwSbAJHrxIi5i-GvJegbA2XOXqG0W-y5BWgYQpMZBkJpVXHnuHBI6bY?purpose=inline)

**Cloudflare R2**

Media storage

[omv6:docker_in_omv \[omv-extras.org\]](https://images.openai.com/static-rsc-4/ZHUgVPL5puLp_1GSrZXNgRPXrJprRcfwUdPZLnn3YgdapXevIQoLhpVVRXdJlVFflc8gXKSMsHLdZzBWWeMS5spzZe3Yb0-CpLP779ryt44I7rJTuWvNVMYSUSASZxzq-uBODtzbFKQ0zncLYfGEEsXa8jG8bp_Y9uwQM-9_YGo?purpose=inline)

**Docker**

Development and deployment

**OAuth 2.0**

Social account authorization

| Additional technology  | Purpose                            |
| ---------------------- | ---------------------------------- |
| TypeScript             | Type safety across the application |
| TanStack Query         | Frontend API state management      |
| FFmpeg / FFprobe       | Media processing and validation    |
| Swagger / OpenAPI      | API documentation                  |
| SMTP or email provider | Invitations and password resets    |
| Pino                   | Application logging                |
| Jest + Playwright      | Automated testing                  |

These are my proposed architectural choices, not requirements imposed by your existing HTML.

## **3. Complete system architecture**

The background worker is especially important. When your computer is turned off, your phone is disconnected, or nobody has Postroom open, scheduled posts should still publish through your hosted backend.

## **4. Social media API and developer account requirements**

You need to register Postroom with four developer ecosystems to support the five platforms in your frontend.

| Platform  | Required API                        | Developer portal                                                                   |
| --------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| Facebook  | Meta Graph API                      | [Meta Developers](https://developers.facebook.com/?utm_source=chatgpt.com)         |
| Instagram | Instagram Platform API              | [Meta Developers](https://developers.facebook.com/?utm_source=chatgpt.com)         |
| TikTok    | Content Posting API                 | [TikTok Developers](https://developers.tiktok.com/?utm_source=chatgpt.com)         |
| YouTube   | YouTube Data API and Analytics API  | [Google Cloud Console](https://console.cloud.google.com/?utm_source=chatgpt.com)   |
| LinkedIn  | Posts and Community Management APIs | [LinkedIn Developers](https://www.linkedin.com/developers/?utm_source=chatgpt.com) |

You do not need to create a developer app for every client. You register your Postroom application with each provider, and multiple clients authorize it.

### **Platform capabilities**

| Functionality    | FB             | IG                | TikTok        | YouTube | LinkedIn    |
| ---------------- | -------------- | ----------------- | ------------- | ------- | ----------- |
| Video publishing | Yes            | Yes               | Yes           | Yes     | Yes         |
| Photo publishing | Yes            | Yes               | Yes           | No      | Yes         |
| Multiple images  | Yes            | Yes               | Yes           | No      | Yes         |
| Stories          | Eligible Pages | Eligible accounts | —             | —       | —           |
| Scheduling       | Yes\*          | Yes\*             | Conditional\* | Yes\*   | Yes\*       |
| Analytics        | Yes            | Yes               | Limited       | Yes     | Conditional |
| OAuth connection | Yes            | Yes               | Yes           | Yes     | Yes         |

\\\*Scheduling is handled primarily by Postroom's backend, subject to each platform's API capabilities, consent requirements and policies.

### **Important platform restrictions**

- **Facebook:** Focus on Facebook Pages rather than personal profiles.

- **Instagram:** Professional accounts are required. Stories have additional account eligibility restrictions.&#x20;

  [image](https://www.google.com/s2/favicons?domain=https://www.postman.com\&sz=32)

  Postman API Network+1

- **TikTok:** Public direct posting requires an audit. TikTok also requires specific publishing controls and creator consent, which must be incorporated into your composer.&#x20;

  [image](https://www.google.com/s2/favicons?domain=https://developers.tiktok.com\&sz=32)

  TikTok for Developers+1

- **YouTube:** Requires Google OAuth credentials, API enablement and compliance with upload quotas. Private analytics require separate authorized access.&#x20;

  [image](https://www.google.com/s2/favicons?domain=https://developers.google.com\&sz=32)

  Google for Developers+2

- **LinkedIn:** Personal profile and organization publishing have different permission requirements. Organization management and analytics require applicable product access.&#x20;

  [image](https://www.google.com/s2/favicons?domain=https://learn.microsoft.com\&sz=32)

  Microsoft Learn+1



OpenCode can implement these integrations, but it cannot guarantee that the platforms will approve your developer applications.

## **5. OAuth authorization — Metricool-style connection**

This is the experience you should implement for your clients.

**Connect social accounts**

**f**

**Facebook**

Connect your Facebook Page

Connect

**IG**

**Instagram**

Connect your professional account

Connect

**TT**

**TikTok**

Connect your TikTok account

Connect

**YT**

**YouTube**

Connect your YouTube channel

Connect

**in**

**LinkedIn**

Connect your profile or organization

Connect

Illustrative connection interface. These buttons represent the intended Postroom functionality.

### **Authorization workflow**

**Client clicks Connect**

Inside Postroom

**Backend creates authorization request**

Client ID, scopes, state and PKCE where supported

**Official platform authorization page**

Client logs in and approves access

**OAuth callback**

Platform returns authorization code

**Server-side token exchange**

Retrieve access and refresh tokens where supported

**Discover authorized accounts**

Select Page, profile or channel

**Encrypt and save credentials**

Associate with the correct Postroom client

**Account successfully connected**

Publishing and analytics become available

The access token is obtained automatically. Your client does not need to generate it, copy it, or provide it manually.

### **Token management service**

The backend must maintain:

- Access tokens and refresh tokens (where provided).
- Expiration timestamps.
- Granted permission scopes.
- Platform-specific account IDs.
- Last successful refresh.
- Connection health and authorization status.
- Automatic renewal where supported.
- Reconnection when authorization is revoked or expires.
- Credential encryption at rest.
- Provider-side revocation where supported.

Never send social media access tokens to the frontend.

## **6. Database design**

Use PostgreSQL as the permanent source of truth.

| Table                 | Purpose                                |
| --------------------- | -------------------------------------- |
| `users`               | Registered Postroom users              |
| `sessions`            | Secure authentication sessions         |
| `workspaces`          | Agencies or organizations              |
| `workspace_members`   | Users and workspace roles              |
| `clients`             | Agency's managed brands                |
| `client_members`      | Client-specific team permissions       |
| `invitations`         | Pending team invitations               |
| `social_accounts`     | Connected social profiles              |
| `oauth_credentials`   | Encrypted platform tokens              |
| `oauth_states`        | Temporary authorization transactions   |
| `connection_requests` | Secure client authorization links      |
| `media_assets`        | Uploaded photos and videos             |
| `posts`               | Main content records                   |
| `post_media`          | Ordered post attachments               |
| `post_targets`        | Individual platform publishing records |
| `publish_attempts`    | Publishing attempts and error history  |
| `outbox_events`       | Reliable database-to-queue delivery    |
| `account_metrics`     | Historical account analytics           |
| `post_metrics`        | Individual post performance            |
| `notifications`       | Errors, renewals and alerts            |
| `audit_logs`          | Security and operational activity      |

### **Entity relationships**

A single post should have multiple publishing targets.

For example:

**Post #1042 — Noor Bakers**

Weekend special promotion

Facebook Feed

Published

Instagram Feed

Published

Instagram Story

Published

TikTok

Failed

Overall status

**Partly published**

If TikTok fails, retry only TikTok. Do not publish again on Facebook and Instagram.

Your frontend already follows this concept, so preserve it in the backend.

## **7. Authentication and role-based access control**

Postroom authentication is separate from social media OAuth.

Users need to authenticate to Postroom first. Social account authorization then grants Postroom access to external accounts.

Your existing three roles can be preserved.

| Permission               | Admin | Manager | Editor |
| ------------------------ | ----- | ------- | ------ |
| View all clients         | Yes   | No      | No     |
| View assigned clients    | Yes   | Yes     | Yes    |
| Add clients              | Yes   | No      | No     |
| Invite team members      | Yes   | No      | No     |
| Assign client access     | Yes   | No      | No     |
| Connect social accounts  | Yes   | Yes     | No     |
| Renew authorization      | Yes   | Yes     | No     |
| Remove social accounts   | Yes   | No      | No     |
| Create posts             | Yes   | Yes     | Yes    |
| Schedule posts           | Yes   | Yes     | Yes    |
| Publish posts            | Yes   | Yes     | Yes    |
| Retry failed posts       | Yes   | Yes     | Yes    |
| View permitted analytics | Yes   | Yes     | Yes    |

Every backend endpoint must enforce workspace membership, role permissions and client assignment. Hiding a button in the frontend is not sufficient security.

Remove the existing prototype's **View as user** functionality from production.

### **Client authorization links**

I would add one new feature to your frontend that is particularly useful for an agency.

An agency manager should be able to generate a secure, expiring connection link and send it to a client through WhatsApp or email.

The client opens the link, authorizes their Instagram or Facebook account, and Postroom connects it to the appropriate brand.

The client does not need access to the entire agency dashboard or need to share their social media password.

## **8. Post scheduling and publishing engine**

Use BullMQ workers backed by Redis, with PostgreSQL tracking the permanent publishing state.

Draft created

Validate content and schedule

Save post and enqueue targets

Worker executes at scheduled time

Instagram

Published

Facebook

Published

TikTok

Failed

Update overall post status and notify user

The scheduler needs to support:

- Immediate publishing and future scheduling.
- Timezone-aware execution using UTC internally.
- Editing and cancelling scheduled posts.
- Independent publishing jobs per target.
- Rate limiting and exponential backoff.
- Recovery after server restarts.
- Duplicate publishing protection.
- Token expiration checks before publishing.
- Processing status polling for asynchronous uploads.
- Error categorization and manual retry.
- Reconciliation when a provider accepts a post but the server loses the response.

Do not automatically retry permanent failures or blindly retry a request whose publishing result is unknown.

For posts scheduled in Pakistan, display `Asia/Karachi` but store the actual execution timestamp in UTC.

## **9. Backend API endpoints**

Use versioned REST endpoints under `/api/v1`.

| Method | Endpoint                    | Purpose                    |
| ------ | --------------------------- | -------------------------- |
| POST   | `/auth/register`            | Create account             |
| POST   | `/auth/login`               | Authenticate               |
| POST   | `/auth/logout`              | End session                |
| GET    | `/auth/me`                  | Current user               |
| POST   | `/auth/forgot-password`     | Password recovery          |
| GET    | `/workspaces`               | Accessible workspaces      |
| GET    | `/clients`                  | Accessible clients         |
| POST   | `/clients`                  | Add client                 |
| GET    | `/clients/:id`              | Client details             |
| PATCH  | `/clients/:id`              | Update client              |
| GET    | `/clients/:id/accounts`     | Connected accounts         |
| POST   | `/oauth/:provider/start`    | Start authorization        |
| GET    | `/oauth/:provider/callback` | OAuth callback             |
| POST   | `/oauth/accounts/select`    | Select authorized account  |
| POST   | `/accounts/:id/reconnect`   | Renew connection           |
| DELETE | `/accounts/:id`             | Disconnect account         |
| POST   | `/connection-requests`      | Client authorization link  |
| POST   | `/media/upload-url`         | Generate secure upload URL |
| POST   | `/media/complete`           | Confirm uploaded media     |
| GET    | `/media`                    | Media library              |
| GET    | `/posts`                    | Filter posts               |
| POST   | `/posts`                    | Create draft               |
| PATCH  | `/posts/:id`                | Edit post                  |
| DELETE | `/posts/:id`                | Delete eligible draft      |
| POST   | `/posts/:id/publish`        | Publish now                |
| POST   | `/posts/:id/schedule`       | Schedule post              |
| POST   | `/posts/:id/cancel`         | Cancel scheduled post      |
| POST   | `/targets/:id/retry`        | Retry failed target        |
| GET    | `/dashboard`                | Dashboard statistics       |
| GET    | `/calendar`                 | Calendar data              |
| GET    | `/analytics/overview`       | Aggregated analytics       |
| GET    | `/analytics/accounts/:id`   | Account performance        |
| GET    | `/team`                     | Team members               |
| POST   | `/team/invitations`         | Invite member              |
| PATCH  | `/team/members/:id`         | Update role or access      |
| GET    | `/notifications`            | Notifications              |

## **10. Project folder structure**

I recommend a monorepo so OpenCode can maintain the entire project together.

&#x20;**postroom/**

apps/

web/

React frontend

api/

NestJS REST API

worker/

BullMQ background worker

packages/

database/

Prisma schema and migrations

integrations/

Social platform adapters

shared/

Types and validation

config/

Shared configuration

infra/

docker/

docs/

architecture.md

api-setup.md

deployment.md

tests/

Postroom.html

Original design reference

.env.example

docker-compose.yml

AGENTS.md

README.md

package.json

## **11. Development roadmap**

OpenCode should implement the application in phases instead of attempting everything simultaneously.

### **01**

**Foundation**\
Monorepo, database, Docker, authentication, workspace management and RBAC.

### **02**

**Core application**\
Connect existing frontend to real backend endpoints, client management, team, composer and media storage.

### **03**

**Publishing engine**\
Redis, BullMQ, scheduling, background workers, failure handling and retry mechanisms.

### **04**

**Facebook and Instagram**\
Real OAuth connections, account discovery, publishing and analytics.

### **05**

**Remaining platforms**\
YouTube, LinkedIn and TikTok integrations.

### **06**

**Production readiness**\
Security testing, monitoring, deployment, backups and platform review requirements.

## **12. What you need to do manually**

OpenCode can write the software, but certain things require your involvement as the application owner.

**Developer setup checklist**

0 of 10 completed

Create Meta Developer application

Create TikTok Developer application

Create Google Cloud project

Create LinkedIn Developer application

Purchase or configure Postroom domain

Configure OAuth redirect URLs

Obtain developer credentials

Prepare privacy policy and terms of service

Submit required platform reviews

Configure production hosting and storage

You don't need to complete all of these before development starts. OpenCode can build the infrastructure while you prepare the developer applications.

# **13. Complete master specification for OpenCode**

I've prepared a detailed implementation specification specifically for your existing Postroom frontend.

**POSTROOM_BUILD_SPEC.md**

Complete full-stack implementation specificationApproximately 14 KB · Markdown

**Included in the specification:**

- Complete architecture and technology stack
- Database schema and relationships
- Authentication and authorization
- Five social media integrations
- OAuth and token lifecycle management
- Scheduling and publishing engine
- Media storage and processing
- Analytics and reporting
- Security and tenant isolation
- API endpoint requirements
- Environment variables
- Testing and deployment
- Implementation milestones and acceptance criteria

&#x20; Download master specification&#x20;

Download POSTROOM_BUILD_SPEC.md⁠

## **14. Prompt to give OpenCode**

Put the downloaded Markdown file and your original `Postroom.html` inside your project folder. Then give OpenCode this prompt:

You are acting as a senior full-stack software engineer, software architect, DevOps engineer, and security engineer.

I am building Postroom, a multi-client social media management platform similar to Metricool, specifically designed for social media agencies.

I have already created an interactive frontend prototype in `Postroom.html`.

Read the following files completely before starting:

- `Postroom.html`
- `POSTROOM_BUILD_SPEC.md`

The HTML file is the existing frontend and visual design reference. The Markdown file contains the complete technical requirements and implementation specification.

Your objective is to transform this prototype into a secure, production-oriented, fully functional full-stack application.

**Non-negotiable requirements:**

1. Preserve the existing frontend design, branding, responsiveness, layout, colors, and user experience.
2. Replace all simulated functionality with real backend implementations.
3. Implement persistent PostgreSQL storage.
4. Implement secure authentication and role-based access control.
5. Implement real OAuth authorization for Facebook, Instagram, TikTok, YouTube, and LinkedIn using official APIs.
6. Allow clients to connect social accounts without sharing their passwords or manually providing access tokens.
7. Implement background workers for instant and scheduled publishing.
8. Implement secure token storage, refresh, revocation, and reconnection.
9. Implement real media uploads and analytics.
10. Implement multi-tenant security and client-specific team permissions.
11. Provide Docker configuration, migrations, environment configuration, automated tests, and complete documentation.
12. Never simulate successful API connections, publishing results, or analytics in production.
13. Where developer credentials or external platform approval are required, implement everything possible and document the remaining prerequisites.
14. Do not expose secrets or social media access tokens to the frontend.

First inspect the entire project and create an implementation checklist and AGENTS.md file. Then begin actual development according to the milestones in POSTROOM_BUILD_SPEC.md.

Do not stop after generating a plan. Implement the application in sequential phases, test each phase, resolve errors, and continue with all non-blocked work.

Use current official platform documentation instead of inventing API endpoints or permissions.

At completion, provide the actual implementation status, testing results, setup commands, deployment instructions, and any remaining external blockers.

Begin by analyzing the existing project and implementing Phase 1.

## **15. Expected final product**

Once implemented and the applicable developer applications are approved, Postroom should allow your agency to:

- Manage multiple clients from one dashboard.
- Connect social media accounts through one- or two-click authorization flows.
- Publish one piece of content across multiple platforms.
- Automatically publish scheduled content without keeping the browser open.
- Monitor publishing failures and retry individual platforms.
- Manage employees and their client-specific permissions.
- Retrieve real social media performance analytics.
- Renew expired social account connections.
- Send authorization links directly to clients.

**My recommendation is to build Postroom as an independent platform rather than making it dependent on Metricool's API.** This gives you greater control over your product, infrastructure and future commercialization, although it also makes you responsible for maintaining the integrations and obtaining platform approvals.

The architecture assumes you want a standalone, multi-tenant application suitable for agencies and potentially a commercial SaaS in the future. I have also proposed secure client authorization links as an additional feature beyond your current frontend.

The specification is complete as an implementation brief, but actual social platform integrations have not been implemented or live-tested here. Developer credentials, account eligibility, platform approval and production infrastructure remain external prerequisites.