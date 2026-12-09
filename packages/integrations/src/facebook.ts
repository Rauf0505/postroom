import {
  AnalyticsInput,
  AuthorizationParams,
  DiscoveredAccount,
  MetricSample,
  OAuthTokens,
  ProviderAdapter,
  ProviderCredentials,
  PublishInput,
  PublishResult,
  ValidateResult,
} from './types';
import { httpJson, withQuery } from './http';

const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'read_insights',
];

/**
 * Facebook Pages via Meta Graph API.
 *
 * Documented API surface (verify against developers.facebook.com before deploy):
 * - OAuth dialog: https://www.facebook.com/{version}/dialog/oauth
 * - Token exchange / long-lived token: /oauth/access_token
 * - Pages: /me/accounts, /{page-id}?fields=access_token
 * - Publishing: /{page-id}/feed, /photos, /videos, /photo_stories, /video_stories
 * - Insights: /{page-id}/insights, /{page-id}?fields=followers_count
 *
 * Permissions: pages_show_list, pages_read_engagement, pages_manage_posts,
 * read_insights. App Review / Advanced Access and business verification are
 * external prerequisites. Personal profiles are not supported.
 */
export class FacebookAdapter implements ProviderAdapter {
  readonly provider = 'FACEBOOK' as const;

  constructor(private readonly creds: ProviderCredentials) {}

  private get version(): string {
    return this.creds.apiVersion || 'v23.0';
  }

  private graph(path: string): string {
    return `https://graph.facebook.com/${this.version}/${path}`;
  }

  isConfigured(): boolean {
    return Boolean(this.creds.clientId && this.creds.clientSecret && this.creds.redirectUri);
  }

  getAuthorizationUrl({ state }: AuthorizationParams): string {
    if (!this.isConfigured()) throw new Error('Facebook is not configured.');
    // Facebook Login does not use PKCE; state is still single-use and bound server-side.
    return withQuery(`https://www.facebook.com/${this.version}/dialog/oauth`, {
      client_id: this.creds.clientId,
      redirect_uri: this.creds.redirectUri,
      state,
      response_type: 'code',
      scope: SCOPES.join(','),
    });
  }

  async exchangeCode(code: string): Promise<OAuthTokens> {
    const first = await httpJson<{ access_token: string; expires_in?: number }>(
      withQuery(this.graph('oauth/access_token'), {
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        redirect_uri: this.creds.redirectUri,
        code,
      }),
      { provider: 'Facebook' },
    );
    const long = await httpJson<{ access_token: string; expires_in?: number }>(
      withQuery(this.graph('oauth/access_token'), {
        grant_type: 'fb_exchange_token',
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        fb_exchange_token: first.data.access_token,
      }),
      { provider: 'Facebook' },
    );
    return {
      accessToken: long.data.access_token,
      expiresAt: long.data.expires_in ? new Date(Date.now() + long.data.expires_in * 1000) : undefined,
      scopes: SCOPES,
      tokenType: 'Bearer',
    };
  }

  async discoverAccounts(tokens: OAuthTokens): Promise<DiscoveredAccount[]> {
    const res = await httpJson<{ data: any[] }>(
      withQuery(this.graph('me/accounts'), {
        fields: 'id,name,instagram_business_account{id,username,profile_picture_url}',
        limit: 100,
        access_token: tokens.accessToken,
      }),
      { provider: 'Facebook' },
    );
    return (res.data.data ?? []).map((page: any) => {
      const metadata: Record<string, string> = {};
      if (page.instagram_business_account) {
        metadata.instagramBusinessAccountId = String(page.instagram_business_account.id);
        metadata.instagramUsername = String(page.instagram_business_account.username ?? '');
      }
      return {
        externalAccountId: String(page.id),
        name: String(page.name),
        type: 'PAGE',
        metadata,
      };
    });
  }

  async resolveAccountTokens(tokens: OAuthTokens, account: DiscoveredAccount): Promise<OAuthTokens> {
    const res = await httpJson<{ access_token?: string }>(
      withQuery(this.graph(account.externalAccountId), { fields: 'access_token', access_token: tokens.accessToken }),
      { provider: 'Facebook' },
    );
    if (!res.data.access_token) throw new Error('Facebook did not return a Page access token. Check that you manage this Page.');
    return { ...tokens, accessToken: res.data.access_token };
  }

  async validate(tokens: OAuthTokens, externalAccountId: string): Promise<ValidateResult> {
    try {
      const res = await httpJson<{ id: string; name: string }>(
        withQuery(this.graph(externalAccountId), { fields: 'id,name', access_token: tokens.accessToken }),
        { provider: 'Facebook' },
      );
      return { ok: true, accountName: res.data.name, expiresAt: tokens.expiresAt, scopes: tokens.scopes };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : 'Validation failed' };
    }
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const pageId = input.externalAccountId;
    const token = input.accessToken;
    const first = input.media[0];

    if (input.destination === 'STORY') {
      if (!first) throw new Error('A story needs one photo or video.');
      const path = first.kind === 'IMAGE' ? 'photo_stories' : 'video_stories';
      const body: Record<string, string> = first.kind === 'IMAGE' ? { photo: first.url } : { video: first.url };
      if (input.caption) body.caption = input.caption;
      const res = await httpJson<any>(withQuery(this.graph(`${pageId}/${path}`), { access_token: token }), {
        provider: 'Facebook',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { outcome: 'PUBLISHED', providerPostId: String(res.data.id ?? res.data.post_id ?? '') };
    }

    if (!first) {
      const res = await httpJson<any>(withQuery(this.graph(`${pageId}/feed`), { access_token: token }), {
        provider: 'Facebook',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: input.caption }),
      });
      return { outcome: 'PUBLISHED', providerPostId: String(res.data.id) };
    }

    if (first.kind === 'VIDEO') {
      const res = await httpJson<any>(withQuery(this.graph(`${pageId}/videos`), { access_token: token }), {
        provider: 'Facebook',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          file_url: first.url,
          description: input.caption,
          title: input.title || input.caption.slice(0, 80) || 'Video',
        }),
      });
      return { outcome: 'PROCESSING', providerPostId: String(res.data.id), detail: 'Facebook is processing the video.' };
    }

    if (input.media.length === 1) {
      const res = await httpJson<any>(withQuery(this.graph(`${pageId}/photos`), { access_token: token }), {
        provider: 'Facebook',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: first.url, message: input.caption }),
      });
      return { outcome: 'PUBLISHED', providerPostId: String(res.data.post_id ?? res.data.id) };
    }

    // Multi-photo feed post: upload each photo unpublished, then attach to a feed post.
    const mediaIds: string[] = [];
    for (const m of input.media) {
      const up = await httpJson<any>(withQuery(this.graph(`${pageId}/photos`), { access_token: token }), {
        provider: 'Facebook',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: m.url, published: false }),
      });
      mediaIds.push(String(up.data.id));
    }
    const feed = await httpJson<any>(withQuery(this.graph(`${pageId}/feed`), { access_token: token }), {
      provider: 'Facebook',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        message: input.caption,
        attached_media: mediaIds.map((id) => ({ media_fbid: id })),
      }),
    });
    return { outcome: 'PUBLISHED', providerPostId: String(feed.data.id) };
  }

  async checkPublishStatus(input: PublishInput): Promise<PublishResult> {
    if (!input.providerContainerId && !input.providerPostId) {
      return { outcome: 'PROCESSING', detail: 'No provider id yet.' };
    }
    const id = input.providerPostId || input.providerContainerId;
    const res = await httpJson<any>(
      withQuery(this.graph(String(id)), { fields: 'status,id', access_token: input.accessToken }),
      { provider: 'Facebook' },
    );
    const status = res.data?.status?.video_status;
    if (status && status !== 'ready') {
      return { outcome: 'PROCESSING', providerPostId: String(id), detail: `Video status: ${status}` };
    }
    return { outcome: 'PUBLISHED', providerPostId: String(id) };
  }

  async fetchAccountMetrics(input: AnalyticsInput): Promise<MetricSample[]> {
    const since = Math.floor(input.from.getTime() / 1000);
    const until = Math.floor(input.to.getTime() / 1000);
    const measuredAt = new Date();
    const out: MetricSample[] = [];
    const pageId = input.externalAccountId;

    try {
      const page = await httpJson<any>(
        withQuery(this.graph(pageId), { fields: 'followers_count,fan_count', access_token: input.accessToken }),
        { provider: 'Facebook' },
      );
      const followers = Number(page.data.followers_count ?? page.data.fan_count ?? 0);
      out.push({
        metricName: 'followers',
        value: followers,
        periodStart: input.from,
        periodEnd: input.to,
        measuredAt,
        source: 'facebook:page_followers',
      });
    } catch {
      // Page follower count requires a permission; leave metric unavailable rather than fabricating.
    }

    try {
      const res = await httpJson<any>(
        withQuery(this.graph(`${pageId}/insights`), {
          metric: 'page_impressions_unique,page_post_engagements',
          period: 'day',
          since,
          until,
          access_token: input.accessToken,
        }),
        { provider: 'Facebook' },
      );
      for (const series of res.data.data ?? []) {
        for (const point of series.values ?? []) {
          const end = new Date(point.end_time);
          const start = new Date(end.getTime() - 24 * 3600 * 1000);
          out.push({
            metricName: series.name === 'page_impressions_unique' ? 'reach_unique' : 'post_engagements',
            value: Number(point.value) || 0,
            periodStart: start,
            periodEnd: end,
            measuredAt,
            source: `facebook:${series.name}`,
          });
        }
      }
    } catch {
      // Insights need read_insights + Page role; mark unavailable.
    }
    return out;
  }
}
