# Connect every social platform

**Postroom currently supported providers:** Facebook Pages, Instagram professional
accounts, TikTok, YouTube, and LinkedIn personal profiles + organizations.

**Checked against Postroom’s current adapters on Friday, 11 December 2026.**
Provider portals, review rules, scopes, API versions, quotas and account
eligibility change. Confirm the linked official documentation before submitting
for review. Missing credentials show **Not configured**; Postroom never claims a
connection or published post without a successful provider call.

Use your real deployed HTTPS base URL. In this guide it is called:

```text
https://YOUR-POSTROOM-DOMAIN
```

Example Vercel URL:

```text
https://postroom-nu.vercel.app
```

Replace `YOUR-POSTROOM-DOMAIN` everywhere. Do not use `localhost` for any
provider app registration you intend to deploy publicly.

---

## 0. Prerequisites for every platform

### Postroom account and permissions

1. Deploy Postroom web on **Vercel**:
   - Framework: **Next.js**
   - Root directory: **`apps/web`**
   - Same-origin web + API at `https://YOUR-POSTROOM-DOMAIN`
   - `APP_BASE_URL=https://YOUR-POSTROOM-DOMAIN`
   - `API_BASE_URL=https://YOUR-POSTROOM-DOMAIN`
   - `COOKIE_SECURE=true`
   - `PUBLISHING_TEST_ADAPTER=0`
   - `NODE_ENV=production`
2. Sign in as **Admin** or **Manager**. Only those roles connect/renew accounts.
   **Editor** cannot connect accounts.
3. Create/open a **client**. Clients keep separate social accounts.
4. **YouTube** permits multiple eligible channels per provider/client. Other
   providers currently allow **one active account per provider per client**.
   Use separate clients for separate non-YouTube Pages, Instagram accounts,
   TikTok accounts or LinkedIn identities on that client.
5. Keep secrets in Vercel **server environment variables**, worker host secrets,
   or a secret manager. Never expose provider private keys, access tokens,
   refresh tokens, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `DATABASE_URL`, or
   `REDIS_URL` in `NEXT_PUBLIC_*`, frontend code, screenshots or Git.
6. `.env.example` contains placeholders only. Put actual values in ignored `.env`
   locally, not in tracked examples.

### Required shared Postroom environment

```text
APP_BASE_URL=https://YOUR-POSTROOM-DOMAIN
API_BASE_URL=https://YOUR-POSTROOM-DOMAIN
SESSION_SECRET=<random-32-plus-bytes>
TOKEN_ENCRYPTION_KEY=<base64-encoded-32-byte-key>
TOKEN_ENCRYPTION_KEY_VERSION=1
COOKIE_SECURE=true
DATABASE_URL=<Supabase-pooled-or-PostgreSQL-URL>
DIRECT_URL=<direct-or-session-PostgreSQL-URL-for-migrations>
REDIS_URL=<hosted-Redis-URL;-rediss-if-TLS>
SMTP_HOST=...
SMTP_PORT=...
SMTP_USER=...
SMTP_PASSWORD=...
SMTP_FROM=...
SMTP_SECURE=true
```

Supabase projects: `DATABASE_URL` uses pooled **port 6543** with
`pgbouncer=true&sslmode=require`; `DIRECT_URL` uses session/direct **port 5432**
with `sslmode=require`. Password special characters in PostgreSQL URLs must be
URL-encoded. Run `pnpm db:deploy`.

### Required always-on publishing worker

**Vercel alone does not run scheduled posts.** Deploy `apps/worker` separately on
Railway, Render paid, Fly.io, a VPS, or another always-on Node host.

Give the worker:

- Same `DATABASE_URL`, `REDIS_URL`, `TOKEN_ENCRYPTION_KEY`, key version.
- Same provider app keys + redirect values needed by the adapter.
- Same **ImageKit** credentials.
- `NODE_ENV=production`, `PUBLISHING_TEST_ADAPTER=0`.

```bash
pnpm install --frozen-lockfile
pnpm --filter @postroom/shared build
pnpm --filter @postroom/database build
pnpm --filter @postroom/integrations build
pnpm --filter @postroom/worker build
node apps/worker/dist/main.js
```

### Required media setup (ImageKit.io)

Social platforms need publicly reachable media. Postroom uploads private files to
ImageKit and generates short-lived signed URLs for providers.

```text
IMAGEKIT_URL_ENDPOINT=https://ik.imagekit.io/your_imagekit_id
IMAGEKIT_PUBLIC_KEY=public_...
IMAGEKIT_PRIVATE_KEY=private_...
```

Only `IMAGEKIT_PUBLIC_KEY` is “public” inside ImageKit. It is still a server
value here; **never expose `IMAGEKIT_PRIVATE_KEY`.**

For **PULL_FROM_URL** publishing, verify your ImageKit domain or URL prefix in
each provider that requires it. This is especially relevant to TikTok. Check
format, size, duration, resolution and processing restrictions. Postroom checks
file kind/size + magic bytes, but provider-side checks still apply.

---

## Universal Postroom connection flow

For every provider:

1. **Sign in** as Admin or Manager.
2. Open **Clients → choose client → Social accounts → Add account**.
3. Choose Facebook / Instagram / TikTok / YouTube / LinkedIn.
4. Postroom creates short-lived, single-use, random **OAuth state**; PKCE is used
   where supported. State is bound to workspace, client, provider and initiator.
5. You are redirected to the provider’s **official authorization page**.
6. Sign in on that page and approve only requested permissions.
7. Provider redirects to your exact registered callback.
8. Postroom exchanges the code on the backend; it never asks for a social
   password or token.
9. Postroom discovers real Pages/accounts/channels; it does not trust a typed
   handle.
10. Select the intended account/profile and confirm.
11. Only after real account discovery, permission checks and encrypted credential
    storage succeed does Postroom show **Connected**.
12. Test in a safe account. No real client content should be published without
    authorization.

**If the provider says Not configured:** check every required key, exact callback,
`APP_BASE_URL`, `API_BASE_URL`, scope/product granted, and redeploy/restart.
**If an account is not listed:** verify eligible account type, Page/channel role,
linked Page, organization admin, app role, and provider review.
**If login expires:** reconnect; Postroom asks for explicit confirmation before
retrying old failed targets.
**Retry:** retries only the failed target, never already-published targets.
**Disconnect:** removes local credentials and tries provider revocation where
supported; **it does not delete remote posts.**
**Connection link:** Admin/Manager can create a secure one-time link scoped to
one client/provider, expiring in 7 days; send it without dashboard access.

---

## Callback + environment table

| Provider | Products to add | Scopes Postroom requests | Required environment | Exact callback |
| --- | --- | --- | --- | --- |
| Facebook | Facebook Login for Business | `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `read_insights` | `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI`, `FACEBOOK_API_VERSION=v26.0` | `https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/facebook/callback` |
| Instagram | Facebook Login for Business + Instagram; linked Facebook Page | `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement` | `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET`, `INSTAGRAM_REDIRECT_URI`, `FACEBOOK_API_VERSION=v26.0` | `https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/instagram/callback` |
| TikTok | Login Kit + Content Posting API + Direct Post | `user.info.basic`, `user.info.stats`, `video.publish` | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI` | `https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/tiktok/callback` |
| YouTube | YouTube Data API v3 + YouTube Analytics API; OAuth Web app | `https://www.googleapis.com/auth/youtube.upload`, `https://www.googleapis.com/auth/youtube.readonly`, `https://www.googleapis.com/auth/yt-analytics.readonly` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | `https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/youtube/callback` |
| LinkedIn | Share on LinkedIn; optional Community Management API for organizations | `openid`, `profile`, `w_member_social`; optional organization scopes | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI`, `LINKEDIN_API_VERSION=202611`, `LINKEDIN_ORG_SCOPES=true` | `https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/linkedin/callback` |

### Currently generated content

**Postroom media type:** choose `PHOTO`, `VIDEO`, or `CAROUSEL`.

- `PHOTO` = exactly one image.
- `VIDEO` = exactly one video.
- `CAROUSEL` = **2–10 images only**; mixed image/video carousels are rejected.
- All selected content receives a **`FEED`** target.
- **`STORY`** is a separate optional target only for providers whose verified
  capability says Story support: currently **Facebook + Instagram**. Other
  providers reject it.
- Story targets require exactly one media item; not every image/video satisfies
  provider eligibility.
- The current composer exposes **Feed + optional Story**, not separate
  `SHORT` / `REEL`. `SHORT`, `REEL`, `FEED`, `STORY` exist in shared schemas;
  provider-specific routes must not be assumed unless documented below.

| Provider | Accepted `PHOTO` | Accepted `VIDEO` | Accepted `CAROUSEL` | `FEED` | `STORY` | Caption limit in Postroom | Special settings / actual provider behavior |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Facebook Pages | Photo | Video + provider processing | Up to 10 images | Yes | Photo/video story on eligible Page | 63,206 | Feed has no separate title. Story uses provider Story endpoint; Page eligibility + format restrictions. |
| Instagram professional | Photo | **Video shared as Reel + feed** + provider processing | Up to 10 images | Yes | Photo/video story on eligible account | 2,200 | Content container; `FINISHED` before `media_publish`. |
| TikTok | Photo + photo carousel | Video + provider processing | Photos only | Yes | No | 2,200 | Explicit privacy + interaction + branded-content disclosures + consent; per-creator restrictions; scheduled re-validation. |
| YouTube | No | Video + provider processing | No | Yes | No | 5,000 description | Required `youtubeTitle` (schema max 100); `private`, `unlisted`, `public`; `youtubeMadeForKids`. |
| LinkedIn personal / organization | Photo | Video + provider processing | Up to 10 images | Yes | No | 3,000 | Images API + Videos API + Posts API; choose personal or organization author; provider format restrictions. |

**Caption-only** is implemented inside Facebook’s adapter but is not accepted by
Postroom’s shared `PHOTO` / `VIDEO` / `CAROUSEL` post type. Use Feed with supported
media in the current composer. Postroom’s server rejects unsupported combinations
instead of pretending every network accepts the same formats. Check
provider-specific current restrictions before relying on a post.

---

## 1. Facebook Pages

### A. Create and configure the Meta app

1. Go to **https://developers.facebook.com**.
2. Log in with an account that can create Meta apps; complete any required
   organization/business verification.
3. **My Apps → Create App**. Choose the app type/product setup that includes
   **Facebook Login**, then choose the closest Pages/content use case. Use an app
   name you own, contact email, business/agency account.
4. Add product **Facebook Login for Business**.
5. Open **Facebook Login for Business → Settings** (or Login Kit settings).
6. Add this **Valid OAuth Redirect URI** exactly:

```text
https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/facebook/callback
```

   Keep `META_REDIRECT_URI` exactly identical, including `https`, domain,
   `/api/v1`, `/oauth`, `/facebook`, `/callback`, no trailing slash.
7. Keep client OAuth off; Postroom uses a confidential server-side exchange.
8. Copy **App ID** + **App Secret** into server-only:

```text
META_APP_ID=...
META_APP_SECRET=...
META_REDIRECT_URI=https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/facebook/callback
FACEBOOK_API_VERSION=v26.0
```

   Postroom’s current default is `v26.0`, but check Meta’s version migration page
   before changing/pinning a version. `FACEBOOK_API_VERSION` can be overridden.
9. Request only these permissions. Check current dependencies on Meta’s
   permission reference:
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_manage_posts`
   - `read_insights`
10. **Add yourself as an app admin/developer/tester** while in Standard Access.

### B. Facebook Page + person who connects it

1. Use a real **Facebook Page**, not a personal profile.
2. The person authorizing must be able to manage the Page and perform content
   creation; an **Admin** usually has all required Page tasks. Check that Page
   roles/tasks permit `CREATE_CONTENT`, Page token retrieval and insights.
3. The person’s Facebook login must have appropriate app role until Advanced
   Access is granted.
4. Choose which Page to share on Facebook during authorization.
5. Confirm Postroom discovered `id`, `name`, available Page access token.

### C. Connect in Postroom

1. Admin/Manager → client → **Add account → Facebook**.
2. Sign in on Facebook’s own page.
3. Approve requested permissions.
4. Select your Page.
5. Confirm; status becomes Connected only after discovery + encrypted token save.
6. Reconnect if status changes to Expiring/Expired/Error.
7. Disconnect removes local Page token; remote posts remain.

### D. App Review / external approval

- **Standard Access:** test only people with app roles / Page access.
- **Advanced Access:** other clients require requesting Advanced Access for
  `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`, `read_insights`
  as needed, completing **App Review**, usually **Business Verification**, and
  meeting Meta policy.
- Screencasts must show each permission, actual Facebook Page selection,
  connection, publishing supported media, status and analytics; do not show
  unrelated scopes.
- Facebook reviews screenshots, test user instructions, test Page, privacy
  policy, terms, app domain and accurate data handling.

### E. Test + analytics

1. Start with a test photo on the test Page. Then test video, carousel and
   eligible Story only if the Page qualifies.
2. Confirm per-target status and remote post. Confirm failure doesn’t cause
   already-published targets to retry.
3. Schedule a test and run the worker.
4. Check metrics shown are real; **Unavailable** means provider didn’t return or
   permission/version doesn’t allow it. No reach is inferred. Verify current
   metric names in Meta’s versioned insights docs.

---

## 2. Instagram professional accounts

### A. Meta app + products

1. Use the same **Meta Developer** app as Facebook or create a Business app.
2. Add **Facebook Login for Business** and **Instagram** (currently Postroom uses
   Facebook Login for Instagram; it does not use a separate Instagram Login
   flow).
3. Add exact callback:

```text
https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/instagram/callback
```

4. Set environment:

```text
INSTAGRAM_CLIENT_ID=<Meta-App-ID-or-Instagram-product-client-id>
INSTAGRAM_CLIENT_SECRET=<matching-secret>
INSTAGRAM_REDIRECT_URI=https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/instagram/callback
FACEBOOK_API_VERSION=v26.0
```

   In this implementation `INSTAGRAM_CLIENT_ID/SECRET` are used by Postroom but
   the provider redirect still goes through Facebook Login. They normally match
   the Meta app credentials. Check whether Meta assigns a separate Instagram
   product key before using a different value.
5. Request only:
   - `instagram_basic`
   - `instagram_content_publish`
   - `instagram_manage_insights`
   - `pages_show_list`
   - `pages_read_engagement`
6. Confirm current product name, scope names and approval requirements in Meta’s
   Instagram platform docs.

### B. Instagram + Page requirements

1. Convert the Instagram account to **Professional**: **Creator** or **Business**,
   not Personal. A Business account is typical.
2. Link the Instagram professional account to a **Facebook Page**.
3. The authorizing person needs required Page + Instagram roles, including Page
   content-creation access and Instagram content publishing permission.
4. Select the discovered `instagram_business_account`, not a personal account.
5. Keep one Instagram account per Postroom client, or create separate clients.

### C. Connect in Postroom

1. Admin/Manager → client → **Add account → Instagram**.
2. Sign in on Facebook/Instagram’s official page.
3. Approve requested permissions.
4. Select the professional account.
5. Confirm; Postroom retrieves a Page-level token for publishing and stores it
   encrypted; no token reaches the browser.

### D. Publishing flow Postroom implements

1. Postroom creates an Instagram **container**.
2. Single image uses image container; single video uses Reels-style video
   container and shares to feed; photo/video **Story** is separate + explicitly
   selected; multi-image carousel uses child containers + carousel container.
3. Postroom polls `status_code`; publish only when `FINISHED`. `IN_PROGRESS`
   remains processing; `ERROR`/`EXPIRED` fails; unknown results require
   reconciliation.
4. `media_publish` returns provider id. No published claim before that call
   succeeds.
5. Caption limit is checked at 2200 characters. Carousel up to 10 **images** in
   Postroom; mixed image/video carousels are rejected. Provider-specific slide format/duration/size checks still apply.
6. Image/video URLs must be publicly reachable during provider ingestion;
   short-lived signed ImageKit URLs must remain valid. Verified domains may be
   required.

### E. Review + testing

- Request Advanced Access + App Review + required business verification for
  clients who don’t have app/Page roles.
- Review `instagram_content_publish`, `instagram_manage_insights`, Page
  permissions separately; stories need eligibility review.
- Test feed image, Reel/video, carousel, Story on permitted account; verify
  scheduled retry only targets failed destination.
- Analytics uses stored provider metrics; `reach` vs `impressions`, follower
  audience and period-unique reach are not treated as interchangeable. Missing
  metrics stay unavailable.

---

## 3. TikTok

### A. Developer account + app

1. Go to **https://developers.tiktok.com**.
2. Create/sign in to organization; complete required identity/organization
   checks. Choose **Production** app. Use **Sandbox** for testing.
3. App name `postroom`, icon, category, accurate description, public website,
   matching public terms + privacy URLs.
4. **Products → Add products**:
   - **Login Kit**
   - **Content Posting API**
   - Do not add Share Kit / Display API / Research API / Green Screen Kit /
     Community Content API unless implementing separate features.
5. In Content Posting API enable **Direct Post**.
6. **Scopes**:
   - `user.info.basic`
   - `user.info.stats`
   - `video.publish`
   - `user.info.basic` may already be enabled.
   - **Do not add `video.upload`.** Postroom’s current path is `DIRECT_POST`;
     it does not implement upload-to-draft. A permitted inbox result can be
     reported as `AWAITING_USER_ACTION`, not claimed published.
7. **Login Kit → Redirect URI**:

```text
https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/tiktok/callback
```

8. Set server environment:

```text
TIKTOK_CLIENT_KEY=<Client key>
TIKTOK_CLIENT_SECRET=<Client secret A or B>
TIKTOK_REDIRECT_URI=https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/tiktok/callback
```

   Key + secret must match **Sandbox vs Production**. Add them to Vercel + worker.
9. Add test users in Sandbox. Register callbacks separately per environment.

### B. Connect a TikTok creator

1. Creator chooses which TikTok profile to authorize; no TikTok password is
   shared.
2. Connect in Postroom as Admin/Manager.
3. Approve requested `user.info.basic`, `user.info.stats`, `video.publish`.
4. Select returned creator; confirm name + type. `POSTMODE`/account eligibility
   must permit posting.
5. Reconnect if token expired/revoked. Retry old failed content only after
   explicit confirmation.

### C. Every TikTok post requires

1. Photo, video, or photo carousel supported by TikTok + Postroom.
2. Caption + accurate source permission.
3. **Privacy choice; no default.** Choose from currently returned
   `privacy_level_options`:
   - `PUBLIC_TO_EVERYONE`
   - `MUTUAL_FOLLOW_FRIENDS`
   - `FOLLOWER_OF_CREATOR`
   - `SELF_ONLY`
   only when TikTok returns that option for this creator.
4. **Comments** setting.
5. **Duet** setting for video; **Stitch** setting for video; these are disabled
   when creator settings restrict them.
6. **Branded content disclosure**:
   - Content promotes your brand.
   - Content promotes another brand/business.
   - Branded content cannot use `SELF_ONLY`.
   - Follow TikTok’s commercial-content rules + permission requirements.
7. **Explicit consent** to share content to TikTok with chosen settings.
8. Check maximum video duration, file format, size, resolution, caption length,
   number of images and provider restrictions.
9. Scheduled posts re-query **Creator Info** at publish time; choices aren’t
   assumed to remain valid.

### D. Media verification + audit

1. ImageKit `PULL_FROM_URL` requires verifying the media domain or URL prefix.
2. TikTok requires verified domains/prefixes for hosted pulls.
3. Content shown must comply with TikTok Content Sharing Guidelines + Terms.
4. **Audit:** unaudited apps are restricted, often to private viewing; public
   posting requires a successful Content Posting API audit. All unaudited content
   is restricted to private viewing per TikTok; some test restrictions require a
   private test account. Do not claim public posting before approval.
5. Review submission requires accurate app details, public URLs matching
   Web/Desktop URL, privacy + interaction + disclosure flows, sandbox testing,
   and a demo video. Remove unneeded scopes.
6. Check `spam_risk`, `reached_active_user_cap`, `spam_risk_too_many_posts`,
   `privacy_level_option_mismatch`, `scope_not_authorized`, quota/rate-limit
   errors; only retry according to error + reconciliation. Do not blindly retry
   ambiguous writes.

### E. Analytics

`user.info.stats` provides follower/like/following/video counts when authorized;
Postroom reads available counts. TikTok exposes limited per-post analytics;
unavailable metrics are not estimated. Content Posting status is separate from
analytics.

---

## 4. YouTube

### A. Google Cloud Console project + APIs

1. Go to **https://console.cloud.google.com**.
2. Create or select a project; accept required terms; enable billing if needed.
3. **APIs & Services → Library** enable:
   - **YouTube Data API v3**
   - **YouTube Analytics API**
4. Choose test content you own and test channel(s); confirm upload quota.

### B. OAuth consent screen

1. Configure **Google Auth Platform / OAuth consent screen**.
2. App name, support email, logo, homepage, privacy policy, terms, authorized
   domain(s); complete organization verification as needed.
3. Add scopes:
   - `https://www.googleapis.com/auth/youtube.upload`
   - `https://www.googleapis.com/auth/youtube.readonly`
   - `https://www.googleapis.com/auth/yt-analytics.readonly`
4. Add test users while in testing. Confirm scope classification; some scopes
   require Google verification/audit before external users.
5. Request offline access; Postroom sends `access_type=offline`; **Postroom sends
   `prompt=consent`** to obtain a refresh token. If Google doesn’t return a new
   refresh token on re-auth, disconnect/reconnect and choose consent again;
   Google may return an existing refresh token unless revoked.

### C. OAuth client + redirect

1. **Credentials → Create Credentials → OAuth client ID**.
2. Type **Web application**.
3. Add **Authorized JavaScript origin** if required:

```text
https://YOUR-POSTROOM-DOMAIN
```

4. Add exact **Authorized redirect URI**:

```text
https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/youtube/callback
```

5. Copy client id + secret into server environment:

```text
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/youtube/callback
```

### D. Connect + channel selection

1. Connect in Postroom as Admin/Manager.
2. Choose the Google account that owns/manages the channel.
3. Approve requested permissions; disable any scope you don’t want only if
   publishing/analytics then can’t work.
4. Select the real returned **channel**, not type a handle.
5. Check connection; reconnect if refresh token revoked/expired.

### E. Create a YouTube post

1. **Video only.** Photo/carousel are disabled.
2. Add MP4/MOV/WebM source in Postroom; confirm provider-supported video format,
   codec, resolution, duration, audio, size, thumbnails + metadata.
3. **Required YouTube title** (max Postroom check 100; check provider’s current
   limit). Caption becomes description within provider limit.
4. Choose privacy `private`, `unlisted`, or `public`. Public uploads may need
   channel verification.
5. Set `youtubeMadeForKids` accurately; choose other provider-required audience
   / disclosure fields if added. No content should use wrong audience settings.
6. Postroom starts a **resumable upload**, uploads bytes, target stays
   **Processing** until provider confirms processing, not merely upload
   acceptance. Check `rejectionReason`, `failureReason`, quota.
7. Scheduled uploads happen at worker publish time; `scheduledAt` in Postroom
   is not a separate native YouTube schedule.
8. Published status does not guarantee public visibility if privacy `private` or
   `unlisted`, or if provider processing/verification restricts it.

### F. Review + analytics

- Check current Google verification requirements for
  `https://www.googleapis.com/auth/youtube.upload`,
  `https://www.googleapis.com/auth/youtube.readonly`, and
  `https://www.googleapis.com/auth/yt-analytics.readonly`.
- Confirm channel ownership, authorized domain, privacy/terms, test + demo.
- Check daily **upload quota**, request quota, unit quota, `quotaExceeded`,
  `rateLimitExceeded`, `forbidden`, `invalidTitle`, `invalidDescription`,
  `invalidMetadata`, `processingFailure`. Don’t retry permanent errors blindly.
- Analytics uses stored channel metrics + YouTube Analytics when authorized:
  `views`, `watch_minutes`, `subscribers_gained`, `subscribers`, etc.; report
  unavailable metrics as null, not zero. Check metric names + retention + access
  in current Google docs. Don’t total unique reach incorrectly.

---

## 5. LinkedIn

### A. Create LinkedIn app + Page

1. Go to **https://www.linkedin.com/developers**.
2. Create an app; select an associated **LinkedIn Page** if creating/using one.
   You need appropriate admin rights on the Page.
3. Add public app website, logo, privacy policy + legal agreement; complete
   required verification.
4. Copy **Client ID** + **Client Secret**; set:

```text
LINKEDIN_CLIENT_ID=...
LINKEDIN_CLIENT_SECRET=...
LINKEDIN_REDIRECT_URI=https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/linkedin/callback
LINKEDIN_API_VERSION=202611
LINKEDIN_ORG_SCOPES=false
```

5. Add exact **Authorized Redirect URL**:

```text
https://YOUR-POSTROOM-DOMAIN/api/v1/oauth/linkedin/callback
```

### B. Products + scopes

#### Personal profile posting

1. Add **Share on LinkedIn** (or current product providing `w_member_social`).
2. Request base scopes:
   - `openid`
   - `profile`
   - `w_member_social`
3. Connected member authorizes personal-profile publishing.

#### Organization / company page posting

1. Keep `LINKEDIN_ORG_SCOPES=true` in Vercel + worker + local before reconnect.
   Postroom then requests optional scopes:
   - `rw_organization_admin`
   - `w_organization_social`
   - `r_organization_social`
   (conditional on app approval; verify current names in LinkedIn docs).
2. Request approved **Community Management API**; organization posting and
   analytics need applicable products/review, not just a scope checkbox.
3. Page member needs organization admin/content role. LinkedIn documents
   organization roles including `ADMINISTRATOR`, `CONTENT_ADMIN`, `EDITOR`, etc.;
   Postroom’s discovery checks administrator roles. Use `ADMINISTRATOR`, verify
   current role requirements before relying on other roles.
4. Associated Page vs organization id + organization URN must match author.

### C. Connect + select

1. Connect in Postroom; choose returned **Person** or **Organization**.
2. Person uses `urn:li:person`; organization uses `urn:li:organization`; story
   is rejected.
3. Discover actual organization rather than type a name. Organization discovery
   requires scope + Page role.
4. Reconnect after changing `LINKEDIN_ORG_SCOPES`, scope grants or Page roles;
   old tokens don’t automatically gain permissions.

### D. Publishing flow

1. **Caption/commentary** up to Postroom’s 3000-character check; verify provider
   formatting, mentions, hashtags, links + reserved-character escaping. Accurate
   source + disclosure + consent.
2. **Image**:
   - `POST /rest/images?action=initializeUpload`
   - upload bytes to returned URL
   - reference `urn:li:image` in `content.media` or `multiImage`.
3. **Video**:
   - `POST /rest/videos?action=initializeUpload` with file size
   - PUT each instructed byte range
   - collect `ETag` per part in upload-instruction order
   - `POST /rest/videos?action=finalizeUpload`
   - wait until `AVAILABLE`
   - reference `urn:li:video`.
4. **Multi-image** uploads each image and uses `multiImage`. Postroom supports
   multi-image; verify provider current max (LinkedIn organic multi-image isn’t
   the same as sponsored carousel).
5. **Media type + size**: verify provider image/video format, pixels, bytes,
   duration, thumbnail + processing restrictions.
6. **Current version**: Postroom uses `LinkedIn-Version`, default **`202611`**;
   `X-Restli-Protocol-Version: 2.0.0`. Pin a version supported by LinkedIn and
   check **migration/deprecation** before each renewal. `LINKEDIN_API_VERSION`
   overrides it. Old `202411`, legacy `/v2/assets registerUpload`, or sunset
   versions should not be used.
7. Posts `POST /rest/posts`; provider post id comes back `x-restli-id`.

### E. Review + analytics

- Check current LinkedIn product review for `w_member_social`, Community
  Management API, organization scopes, analytics permissions.
- Show personal + organization flows separately in review.
- Organization follower analytics requires approved access + proper Page role;
  member analytics aren’t available to every app. Missing metrics are not
  invented. Check source metric names + retention.

---

## 6. Social-provider readiness checklist

Repeat for **each** provider:

- [ ] Public HTTPS Postroom domain + matching `APP_BASE_URL` / `API_BASE_URL`.
- [ ] Exact registered callback copied without trailing slash.
- [ ] Correct server environment key names + values in Vercel **and** worker.
- [ ] Redeploy web + restart/redeploy worker.
- [ ] `GET /api/v1/oauth/providers` shows `configured: true`.
- [ ] App + provider scope + product granted.
- [ ] Correct account type + Page/channel/organization role.
- [ ] Account not already connected for that provider/client.
- [ ] Token encryption key backed up; key version + rotation plan.
- [ ] Webhooks not assumed; current adapters poll where needed.
- [ ] Provider quota + rate limits + account eligibility checked.
- [ ] Required domain verification for hosted media.
- [ ] Privacy + terms + data retention + revocation + app review docs ready.
- [ ] Test safe private content first; explicit permission from content owner.
- [ ] Feed + supported carousel + Story + video tested independently.
- [ ] Scheduled test published with browser closed + worker running.
- [ ] Partial failure test retries only failed target.
- [ ] Disconnect tested; remote content not claimed deleted.
- [ ] Analytics compared to provider; unavailable isn’t zero.
- [ ] Logs + database + screenshots + Git scanned for secrets.

---

## 7. Troubleshooting

| Symptom | Check |
| --- | --- |
| **Not configured** | Required env key missing on Vercel + worker; key name typo; redeploy; `GET /api/v1/oauth/providers` shows `configured: false`. |
| OAuth `invalid_request`, `invalid_redirect_uri`, `redirect_uri_mismatch` | Registered URI vs env must match exactly; https; domain; `/api/v1/oauth/{provider}/callback`; no trailing slash. |
| `invalid_scope`, `scope_not_authorized`, `insufficient_scope`, `missing_scope` | Product + scope granted; app review; reconnect to grant new scopes; correct LinkedIn org flag / TikTok account eligibility. |
| State invalid / replay / expired | Start connection again; don’t refresh callback repeatedly; state is single-use short-lived. |
| No Page/channel/account listed | Correct ownership/admin role; linked Page; professional account; organization product; app tester access; provider query filters. |
| OAuth completed but no Connected | Account discovery failed; selected id not returned; validation failed; duplicate provider/client; inspect sanitized error. |
| Token expired / revoked | Reconnect; check provider session revocation; check refresh-token availability; no silent retry. |
| Publish rejected | Content type, format, size, caption, title, privacy, duration, domain, consent, provider policy, per-account limits. |
| Stuck processing | Worker running; shared Redis/Postgres; provider processing; check reconciler; **do not retry ambiguous writes blindly.** |
| Partial published | Inspect per target; retry only failed + safe reconciliation; published targets are never republished. |
| Analytics unavailable | Scope + product + account role + provider support + sync schedule + retention; null ≠ zero. |
| Worker not scheduling | Worker always on; same DB + Redis + encryption key; outbox backlog; worker logs; scheduled UTC vs client timezone. |

---

## 8. References

- **Facebook Pages API:** https://developers.facebook.com/documentation/pages-api
- **Facebook Page posts + permissions:** https://developers.facebook.com/docs/pages-api/posts
- **Facebook permissions reference:** https://developers.facebook.com/documentation/development/permissions
- **Facebook Login:** https://developers.facebook.com/docs/facebook-login
- **Graph API versioning:** https://developers.facebook.com/docs/graph-api/changelog/versions
- **Instagram Platform:** https://developers.facebook.com/docs/instagram-platform
- **Instagram content publishing:** https://developers.facebook.com/docs/instagram-platform/content-publishing
- **TikTok app registration:** https://developers.tiktok.com/doc/getting-started-create-an-app
- **TikTok Login Kit:** https://developers.tiktok.com/doc/login-kit-overview
- **TikTok Content Posting Direct Post:** https://developers.tiktok.com/docs/en/content-posting-api-get-started
- **TikTok Content Posting Upload:** https://developers.tiktok.com/docs/en/content-posting-api-get-started-upload-content
- **TikTok Query Creator Info:** https://developers.tiktok.com/docs/en/content-posting-api-reference-query-creator-info
- **TikTok scopes:** https://developers.tiktok.com/doc/scopes-overview
- **TikTok Content Sharing Guidelines:** https://developers.tiktok.com/doc/content-sharing-guidelines
- **Google YouTube Data API:** https://developers.google.com/youtube/v3
- **Google OAuth:** https://developers.google.com/identity/protocols/oauth2
- **YouTube resumable upload:** https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
- **YouTube Analytics:** https://developers.google.com/youtube/analytics
- **LinkedIn apps + authentication:** https://learn.microsoft.com/en-us/linkedin/shared/authentication/authentication
- **LinkedIn Posts API:** https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
- **LinkedIn Images API:** https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api
- **LinkedIn Videos API:** https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api
- **LinkedIn versioning + migrations:** https://learn.microsoft.com/en-us/linkedin/marketing/versioning
- **LinkedIn Community Management API:** https://learn.microsoft.com/en-us/linkedin/marketing/community-management

---

## Bottom line

For each provider, the shortest correct sequence is:

```text
create official provider app
→ add required product
→ add exact callback
→ add required scopes
→ configure server-only keys
→ verify eligible connected account
→ reconnect in Postroom
→ test safe private content
→ verify per-target publishing + analytics
→ pass required provider review + verified domains
```
