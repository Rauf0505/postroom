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
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_insights',
  'pages_show_list',
  'pages_read_engagement',
];

/**
 * Instagram professional accounts via the Instagram Graph API (Facebook Login).
 *
 * Documented surface (verify at developers.facebook.com/docs/instagram-platform):
 * - OAuth through Facebook Login; discover IG accounts under /me/accounts
 * - Publish: POST /{ig-user-id}/media (container), GET /{container-id}?fields=status_code,
 *   POST /{ig-user-id}/media_publish
 * - Insights: GET /{ig-user-id}/insights, GET /{ig-user-id}?fields=followers_count
 *
 * Requires a professional (Creator/Business) account linked to a Facebook Page.
 * Stories and carousels have separate eligibility rules. App Review is external.
 */
export class InstagramAdapter implements ProviderAdapter {
  readonly provider = 'INSTAGRAM' as const;

  constructor(private readonly creds: ProviderCredentials) {}

  private get version(): string {
    return this.creds.apiVersion || 'v26.0';
  }

  private graph(path: string): string {
    return `https://graph.facebook.com/${this.version}/${path}`;
  }

  isConfigured(): boolean {
    return Boolean(this.creds.clientId && this.creds.clientSecret && this.creds.redirectUri);
  }

  getAuthorizationUrl({ state }: AuthorizationParams): string {
    if (!this.isConfigured()) throw new Error('Instagram is not configured.');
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
      { provider: 'Instagram' },
    );
    const long = await httpJson<{ access_token: string; expires_in?: number }>(
      withQuery(this.graph('oauth/access_token'), {
        grant_type: 'fb_exchange_token',
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        fb_exchange_token: first.data.access_token,
      }),
      { provider: 'Instagram' },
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
        fields: 'id,name,instagram_business_account{id,username,name,profile_picture_url}',
        limit: 100,
        access_token: tokens.accessToken,
      }),
      { provider: 'Instagram' },
    );
    const out: DiscoveredAccount[] = [];
    for (const page of res.data.data ?? []) {
      const ig = page.instagram_business_account;
      if (!ig) continue;
      out.push({
        externalAccountId: String(ig.id),
        name: String(ig.username ?? ig.name ?? 'Instagram account'),
        type: 'INSTAGRAM_BUSINESS',
        avatarUrl: ig.profile_picture_url ?? undefined,
        metadata: { parentPageId: String(page.id), parentPageName: String(page.name) },
      });
    }
    return out;
  }

  async resolveAccountTokens(tokens: OAuthTokens, account: DiscoveredAccount): Promise<OAuthTokens> {
    const pageId = account.metadata?.parentPageId;
    if (!pageId) throw new Error('Instagram account is missing its parent Page.');
    const res = await httpJson<{ access_token?: string }>(
      withQuery(this.graph(pageId), { fields: 'access_token', access_token: tokens.accessToken }),
      { provider: 'Instagram' },
    );
    if (!res.data.access_token) throw new Error('Could not obtain the Page access token for this Instagram account.');
    return { ...tokens, accessToken: res.data.access_token };
  }

  async validate(tokens: OAuthTokens, externalAccountId: string): Promise<ValidateResult> {
    try {
      const res = await httpJson<any>(
        withQuery(this.graph(externalAccountId), { fields: 'username,account_type', access_token: tokens.accessToken }),
        { provider: 'Instagram' },
      );
      return { ok: true, accountName: res.data.username, scopes: tokens.scopes, expiresAt: tokens.expiresAt };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : 'Validation failed' };
    }
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const igId = input.externalAccountId;
    const token = input.accessToken;
    const isStory = input.destination === 'STORY';

    // Resume an existing container.
    if (input.providerContainerId) {
      return this.publishContainer(input, input.providerContainerId);
    }

    if (!input.media.length && !input.caption) throw new Error('Instagram needs media or a caption.');

    let containerId: string;
    if (input.media.length > 1) {
      if (isStory) throw new Error('Instagram Stories accept one media item.');
      const children: string[] = [];
      for (const m of input.media.slice(0, 10)) {
        const child = await httpJson<any>(withQuery(this.graph(`${igId}/media`), { access_token: token }), {
          provider: 'Instagram',
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(
            m.kind === 'IMAGE'
              ? { image_url: m.url, is_carousel_item: true }
              : { media_type: 'VIDEO', video_url: m.url, is_carousel_item: true },
          ),
        });
        children.push(String(child.data.id));
      }
      const parent = await httpJson<any>(withQuery(this.graph(`${igId}/media`), { access_token: token }), {
        provider: 'Instagram',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ media_type: 'CAROUSEL', children: children.join(','), caption: input.caption }),
      });
      containerId = String(parent.data.id);
    } else {
      const m = input.media[0];
      const body: Record<string, unknown> = { caption: input.caption };
      if (!m) {
        throw new Error('Instagram does not support text-only posts.');
      } else if (m.kind === 'IMAGE') {
        body.image_url = m.url;
        if (isStory) body.media_type = 'STORIES';
      } else {
        body.video_url = m.url;
        body.media_type = isStory ? 'STORIES' : 'REELS';
        if (!isStory) body.share_to_feed = true;
      }
      const container = await httpJson<any>(withQuery(this.graph(`${igId}/media`), { access_token: token }), {
        provider: 'Instagram',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      containerId = String(container.data.id);
    }

    return this.publishContainer(input, containerId);
  }

  private async publishContainer(input: PublishInput, containerId: string): Promise<PublishResult> {
    const status = await httpJson<any>(
      withQuery(this.graph(containerId), { fields: 'status_code,status', access_token: input.accessToken }),
      { provider: 'Instagram' },
    );
    const code = status.data.status_code;
    if (code === 'ERROR' || code === 'EXPIRED') {
      throw new Error(`Instagram container ${code}: ${status.data.status ?? 'unknown error'}`);
    }
    if (code === 'IN_PROGRESS') {
      return { outcome: 'PROCESSING', providerContainerId: containerId, detail: 'Instagram is processing the media.' };
    }
    if (code !== 'FINISHED') {
      return { outcome: 'PROCESSING', providerContainerId: containerId, detail: `Container status: ${code ?? 'unknown'}` };
    }
    const res = await httpJson<any>(withQuery(this.graph(`${input.externalAccountId}/media_publish`), { access_token: input.accessToken }), {
      provider: 'Instagram',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ creation_id: containerId }),
    });
    return { outcome: 'PUBLISHED', providerPostId: String(res.data.id), providerContainerId: containerId };
  }

  async checkPublishStatus(input: PublishInput): Promise<PublishResult> {
    if (!input.providerContainerId) return { outcome: 'PROCESSING', detail: 'No container id.' };
    return this.publishContainer(input, input.providerContainerId);
  }

  async fetchAccountMetrics(input: AnalyticsInput): Promise<MetricSample[]> {
    const measuredAt = new Date();
    const out: MetricSample[] = [];
    const since = Math.floor(input.from.getTime() / 1000);
    const until = Math.floor(input.to.getTime() / 1000);
    try {
      const profile = await httpJson<any>(
        withQuery(this.graph(input.externalAccountId), { fields: 'followers_count', access_token: input.accessToken }),
        { provider: 'Instagram' },
      );
      out.push({
        metricName: 'followers',
        value: Number(profile.data.followers_count ?? 0),
        periodStart: input.from,
        periodEnd: input.to,
        measuredAt,
        source: 'instagram:followers_count',
      });
    } catch {
      // leave unavailable
    }
    try {
      const res = await httpJson<any>(
        withQuery(this.graph(`${input.externalAccountId}/insights`), {
          metric: 'reach,impressions',
          period: 'day',
          since,
          until,
          access_token: input.accessToken,
        }),
        { provider: 'Instagram' },
      );
      for (const series of res.data.data ?? []) {
        for (const point of series.values ?? []) {
          const end = new Date(point.end_time);
          out.push({
            metricName: series.name === 'reach' ? 'reach_unique' : 'impressions',
            value: Number(point.value) || 0,
            periodStart: new Date(end.getTime() - 24 * 3600 * 1000),
            periodEnd: end,
            measuredAt,
            source: `instagram:${series.name}`,
          });
        }
      }
    } catch {
      // Insights require extra permissions; mark unavailable.
    }
    return out;
  }
}
