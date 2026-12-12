# Provider setup

**Complete, current, step-by-step guide:** [`connect-all-platforms.md`](connect-all-platforms.md).
This concise reference retains adapter details; use the complete guide for every
platform, callback, scope, product, environment key, review requirement and test.

Everything here is an **external prerequisite**. The code is implemented, but
live OAuth, publishing and analytics need developer apps, eligible accounts and
usually review. Until then each provider reports **Not configured** (missing
credentials) or fails with a real provider error; nothing is simulated.

Base rules:

- Register **one Postroom app per provider**; many client accounts authorize it.
- Redirect URIs must exactly match the values in `.env` (scheme, host, port, path).
  The default callback shape is
  `${API_BASE_URL}/api/v1/oauth/{provider}/callback`.
- Production requires public HTTPS callbacks. `localhost` works only for local
  development.
- Prepare a privacy policy, terms of service and data-deletion path before review.
- API versions drift. `FACEBOOK_API_VERSION` and `LINKEDIN_API_VERSION` are
  configurable; re-verify endpoints, scopes and policy before launch.

## Facebook (Pages)

- Portal: https://developers.facebook.com/
- Create a Meta app (Business type), add **Facebook Login for Business**.
- Env: `META_APP_ID`, `META_APP_SECRET`,
  `META_REDIRECT_URI=http://localhost:3100/api/v1/oauth/facebook/callback`,
  optional `FACEBOOK_API_VERSION`.
- Scopes requested by `FacebookAdapter`: `pages_show_list`,
  `pages_read_engagement`, `pages_manage_posts`, `read_insights`.
- Supported accounts: **Facebook Pages** only (not personal profiles). You must
  have a role on the Page for account discovery.
- Publishing: `/feed`, `/photos` (single + unpublished multi-photo), `/videos`,
  `/photo_stories`, `/video_stories`. Story eligibility depends on the Page.
- Analytics: `/{page-id}/insights` (impressions unique, post engagements) and
  followers. Requires `read_insights` and Page role.
- Review: Advanced Access / App Review and often business verification. External.

## Instagram (professional accounts)

- Portal: https://developers.facebook.com/docs/instagram-platform/
- Uses the Meta app + Facebook Login (Instagram Graph API); or register a
  separate Instagram Login product and set the `INSTAGRAM_*` variables.
- Env: `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET`,
  `INSTAGRAM_REDIRECT_URI=http://localhost:3100/api/v1/oauth/instagram/callback`.
- Scopes requested: `instagram_basic`, `instagram_content_publish`,
  `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`.
- Eligible accounts: professional (Creator/Business) linked to a Facebook Page.
- Publishing: container → status poll (`IN_PROGRESS` → `FINISHED`) →
  `media_publish`. Supports images, reels/video, carousels (up to 10) and Stories
  for eligible accounts. A Page token is used for publishing.
- Analytics: `/{ig-user-id}/insights` (reach, impressions) + followers.
- Review: App Review + professional account eligibility. External.

## TikTok

- Portal: https://developers.tiktok.com/
- Create an app with **Login Kit** and **Content Posting API**.
- Env: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`,
  `TIKTOK_REDIRECT_URI=http://localhost:3100/api/v1/oauth/tiktok/callback`.
- Scopes requested: `user.info.basic`, `user.info.stats`, `video.publish`. PKCE
  is used. `video.upload` is not requested because current Postroom uses direct
  posting, not an upload-to-inbox fallback.
- Before rendering publishing options, Postroom queries TikTok **Creator Info**
  and uses the latest `privacy_level_options` (`PUBLIC_TO_EVERYONE`,
  `MUTUAL_FOLLOW_FRIENDS`, `FOLLOWER_OF_CREATOR`, `SELF_ONLY` as returned),
  interaction restrictions and `max_video_post_duration_sec`. No privacy level is
  preselected; explicit per-post consent is required.
- The composer exposes comment/Duet/Stitch disabling, brand-content disclosure
  (`tiktokYourBrand`, `tiktokBrandContent`), provider-required consent and
  creator-specific checks. Branded content cannot use `SELF_ONLY`.
- The publishing worker queries Creator Info again before sending content.
- Publishing uses `PULL_FROM_URL` direct post. **Direct public posting requires
  an approved audit**; unapproved apps can only use permitted flows (e.g.
  upload-to-inbox), which the UI reports as "Action needed", not published.
- Source URLs must come from a domain verified with TikTok; signed object-storage
  URLs may be rejected until a verified media domain is configured.
- Analytics: user info exposes follower/likes/video counts; per-post analytics are
  limited by TikTok. Nothing is estimated.
- Review: Content Posting API audit + content sharing guidelines. External.

## YouTube

- Portal: https://console.cloud.google.com/ `postroom`.
- Enable **YouTube Data API v3** and **YouTube Analytics API**.
- Configure Google Auth Platform / OAuth consent screen; **External + Testing**,
  add a test user, or **Production** with required verification. Create a
  **Web application** OAuth client.
- Env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `GOOGLE_REDIRECT_URI=http://localhost:3100/api/v1/oauth/youtube/callback`
  locally; production `GOOGLE_REDIRECT_URI=https://postroom-nu.vercel.app/api/v1/oauth/youtube/callback`.
  Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` in
  **Vercel production** and the matching always-on **publishing worker**.
  Production `APP_BASE_URL` + `API_BASE_URL=https://postroom-nu.vercel.app`.
  Register the **exact callback** `https://postroom-nu.vercel.app/api/v1/oauth/youtube/callback`
  as an authorized redirect URI. Never put `GOOGLE_CLIENT_SECRET`, access tokens
  or refresh tokens in `NEXT_PUBLIC_*`, frontend code, Git, or committed `.env`
  files. Keep production secrets only in Vercel + worker secret stores.
- Required scopes:
  - `https://www.googleapis.com/auth/youtube.upload`
  - `https://www.googleapis.com/auth/youtube.readonly`
  - `https://www.googleapis.com/auth/yt-analytics.readonly`.
- Postroom sends `access_type=offline`, `prompt=consent`, PKCE S256 + single-use
  OAuth `state`. Google client ID + secret are used **server-side** only. The
  access token + refresh token are encrypted; refresh + revocation are supported.
- Connect as Admin/Manager; discover + select a real YouTube channel. Reconnect
  to grant new scopes or replace revoked/expired credentials. Disconnect removes
  local credentials + attempts provider revocation; it does not delete remote
  posts.
- Video only. Required title maximum **100 characters**; description maximum
  **5000 characters**; privacy `private`, `unlisted`, `public`; accurate
  **Made for Kids** setting. Resumable upload; target stays `PROCESSING` until
  YouTube `uploadStatus=processed`, not merely `uploaded`. Provider failures +
  rejected/failed processing are surfaced; unknown remote writes require
  reconciliation. Published status is separate from visibility/review.
- Production testing: choose `private`, use a test channel + safe test video;
  explicit permission. In Google **Testing**, only added test users can authorize;
  remove test users for production rollout + complete required verification.
- Upload quota: project default **100 uploads/day** in this task; check Google
  Cloud quota + provider limits. Analytics requires channel access + permissions.
- Review: OAuth verification + (for public uploads) channel verification. External.

## LinkedIn

- Portal: https://www.linkedin.com/developers/
- Create an app, associate it with a Page if you need organization posting.
- Env: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`,
  `LINKEDIN_REDIRECT_URI=http://localhost:3100/api/v1/oauth/linkedin/callback`,
  `LINKEDIN_API_VERSION=202611`; verify LinkedIn migrations and renew regularly;
  `LINKEDIN_ORG_SCOPES=true` to request organization scopes.
- Scopes: `openid profile w_member_social`; organization scopes
  `rw_organization_admin w_organization_social r_organization_social` require
  approved products (Community Management API).
- Accounts discovered: the member profile and organizations the member administers.
- Publishing: register upload → binary upload → `/rest/posts` with the
  `LinkedIn-Version` header. Personal and organization authors are distinguished.
- Analytics: organization follower statistics only with approved access; member
  analytics are not exposed by the public API.
- Review: LinkedIn app review for the needed products. External.

## Connection test checklist (per provider, when credentials exist)

1. Open Clients → client → Add account and confirm the provider is no longer
   "Not configured".
2. Complete OAuth with an account you own; confirm the discovered account name
   matches the real account (not a typed handle).
3. Confirm the account shows Connected and a credential row exists (never inspect
   tokens in the browser).
4. Publish a private/unlisted test post; verify the provider URL and that the
   target becomes Published.
5. Schedule a post a few minutes ahead with the worker running; verify it publishes
   with the browser closed.
6. Force an expired token and confirm the UI asks to reconnect instead of failing
   silently.
7. Trigger a provider error (e.g. unsupported media) and verify the target fails
   with a readable, sanitized error and that retry only affects that target.
8. Run an analytics sync and confirm numbers match the provider dashboard, with
   unavailable metrics shown as null.

Record the date, account, API version and result for each provider. Until these
tests run, live support is **BLOCKED**, not "done".
