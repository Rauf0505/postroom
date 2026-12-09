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
import { formEncode, httpJson, withQuery } from './http';

const BASE_SCOPES = ['openid', 'profile', 'w_member_social'];
const ORG_SCOPES = ['rw_organization_admin', 'w_organization_social', 'r_organization_social'];

/**
 * LinkedIn via OAuth 2.0 and the Posts API.
 *
 * Documented surface (verify at learn.microsoft.com/linkedin and
 * linkedin.com/developers):
 * - Authorize: https://www.linkedin.com/oauth/v2/authorization
 * - Token: POST https://www.linkedin.com/oauth/v2/accessToken
 * - User info: GET https://api.linkedin.com/v2/userinfo
 * - Organizations: GET https://api.linkedin.com/v2/organizationAcls?q=roleAssignee
 * - Media: POST https://api.linkedin.com/v2/assets?action=registerUpload
 * - Posts: POST https://api.linkedin.com/rest/posts (LinkedIn-Version header)
 *
 * Personal posting uses w_member_social. Organization posting and analytics
 * require approved Community Management products. Version headers must be
 * updated as LinkedIn sunsets versions.
 */
export class LinkedInAdapter implements ProviderAdapter {
  readonly provider = 'LINKEDIN' as const;
  private readonly apiVersion: string;

  constructor(private readonly creds: ProviderCredentials) {
    this.apiVersion = creds.apiVersion || '202411';
  }

  isConfigured(): boolean {
    return Boolean(this.creds.clientId && this.creds.clientSecret && this.creds.redirectUri);
  }

  getAuthorizationUrl({ state, codeChallenge }: AuthorizationParams): string {
    if (!this.isConfigured()) throw new Error('LinkedIn is not configured.');
    const orgScopes = this.creds.extra?.linkedinOrgScopes === 'true' ? ORG_SCOPES : [];
    return withQuery('https://www.linkedin.com/oauth/v2/authorization', {
      response_type: 'code',
      client_id: this.creds.clientId,
      redirect_uri: this.creds.redirectUri,
      state,
      scope: [...BASE_SCOPES, ...orgScopes].join(' '),
      code_challenge: codeChallenge,
      code_challenge_method: codeChallenge ? 'S256' : undefined,
    });
  }

  async exchangeCode(code: string, codeVerifier?: string): Promise<OAuthTokens> {
    const res = await httpJson<any>('https://www.linkedin.com/oauth/v2/accessToken', {
      provider: 'LinkedIn',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.creds.redirectUri,
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        code_verifier: codeVerifier,
      }),
    });
    return {
      accessToken: res.data.access_token,
      refreshToken: res.data.refresh_token,
      expiresAt: res.data.expires_in ? new Date(Date.now() + res.data.expires_in * 1000) : undefined,
      scopes: String(res.data.scope ?? '').split(' ').filter(Boolean),
      tokenType: 'Bearer',
    };
  }

  async refresh(tokens: OAuthTokens): Promise<OAuthTokens> {
    if (!tokens.refreshToken) throw new Error('LinkedIn token cannot be refreshed. Reconnect the account.');
    const res = await httpJson<any>('https://www.linkedin.com/oauth/v2/accessToken', {
      provider: 'LinkedIn',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
      }),
    });
    return {
      ...tokens,
      accessToken: res.data.access_token,
      refreshToken: res.data.refresh_token ?? tokens.refreshToken,
      expiresAt: res.data.expires_in ? new Date(Date.now() + res.data.expires_in * 1000) : undefined,
    };
  }

  async discoverAccounts(tokens: OAuthTokens): Promise<DiscoveredAccount[]> {
    const headers = { authorization: `Bearer ${tokens.accessToken}` };
    const out: DiscoveredAccount[] = [];
    const me = await httpJson<any>('https://api.linkedin.com/v2/userinfo', { provider: 'LinkedIn', headers });
    if (me.data?.sub) {
      out.push({
        externalAccountId: String(me.data.sub),
        name: [me.data.given_name, me.data.family_name].filter(Boolean).join(' ') || 'LinkedIn member',
        type: 'PERSON',
        avatarUrl: me.data.picture,
        metadata: { authorType: 'person', urn: `urn:li:person:${me.data.sub}` },
      });
    }
    try {
      const orgs = await httpJson<any>(
        withQuery('https://api.linkedin.com/v2/organizationAcls', {
          q: 'roleAssignee',
          role: 'ADMINISTRATOR',
          projection: '(elements*(organizationalTarget))',
        }),
        { provider: 'LinkedIn', headers: { ...headers, 'LinkedIn-Version': this.apiVersion, 'X-Restli-Protocol-Version': '2.0.0' } },
      );
      for (const el of orgs.data.elements ?? []) {
        const urn = String(el.organizationalTarget ?? '');
        const id = urn.split(':').pop();
        if (!id) continue;
        out.push({
          externalAccountId: id,
          name: `Organization ${id}`,
          type: 'ORGANIZATION',
          metadata: { authorType: 'organization', urn },
        });
      }
    } catch {
      // Organization access requires approved products; personal account still works.
    }
    return out;
  }

  async validate(tokens: OAuthTokens, externalAccountId: string): Promise<ValidateResult> {
    try {
      const accounts = await this.discoverAccounts(tokens);
      const match = accounts.find((a) => a.externalAccountId === externalAccountId);
      return match ? { ok: true, accountName: match.name, expiresAt: tokens.expiresAt, scopes: tokens.scopes } : { ok: false, detail: 'Account not returned by LinkedIn.' };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : 'Validation failed' };
    }
  }

  private async registerAndUpload(
    accessToken: string,
    owner: string,
    kind: 'IMAGE' | 'VIDEO',
    mediaUrl: string,
  ): Promise<string> {
    const recipe = kind === 'IMAGE' ? 'urn:li:digitalmediaRecipe:feedshare-image' : 'urn:li:digitalmediaRecipe:feedshare-video';
    const reg = await httpJson<any>('https://api.linkedin.com/v2/assets?action=registerUpload', {
      provider: 'LinkedIn',
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
        'LinkedIn-Version': this.apiVersion,
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: JSON.stringify({
        registerUploadRequest: {
          recipes: [recipe],
          owner,
          serviceRelationships: [{ relationshipType: 'OWNER', identifier: 'urn:li:userGeneratedContent' }],
        },
      }),
    });
    const uploadUrl: string | undefined =
      reg.data?.value?.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
    const asset: string | undefined = reg.data?.value?.asset;
    if (!uploadUrl || !asset) throw new Error('LinkedIn did not return an upload URL.');
    const binary = await fetch(mediaUrl);
    if (!binary.ok) throw new Error(`Could not fetch media for LinkedIn upload (HTTP ${binary.status}).`);
    const bytes = Buffer.from(await binary.arrayBuffer());
    const put = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': kind === 'IMAGE' ? 'image/jpeg' : 'video/mp4' },
      body: bytes,
    });
    if (!put.ok) throw new Error(`LinkedIn media upload failed (HTTP ${put.status}).`);
    return asset;
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    if (!input.media.length) throw new Error('LinkedIn needs at least one image or video.');
    if (input.destination === 'STORY') throw new Error('LinkedIn does not support stories through this API.');

    const org = input.accountMetadata?.authorType === 'organization';
    const author = org ? `urn:li:organization:${input.externalAccountId}` : input.accountMetadata?.urn ?? `urn:li:person:${input.externalAccountId}`;
    const owner = author;

    let content: Record<string, unknown> | undefined;
    if (input.media.length > 1) {
      const images: Array<{ id: string; altText: string }> = [];
      for (const m of input.media) {
        if (m.kind !== 'IMAGE') throw new Error('LinkedIn multi-image posts accept images only.');
        images.push({ id: await this.registerAndUpload(input.accessToken, owner, 'IMAGE', m.url), altText: '' });
      }
      content = { multiImage: { images } };
    } else {
      const asset = await this.registerAndUpload(input.accessToken, owner, input.media[0].kind, input.media[0].url);
      content = { media: { id: asset, altText: '', title: input.title ?? '' } };
    }

    const res = await fetch('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${input.accessToken}`,
        'content-type': 'application/json',
        'LinkedIn-Version': this.apiVersion,
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: JSON.stringify({
        author,
        commentary: input.caption.slice(0, 3000),
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        content,
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`LinkedIn post failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
    }
    const id = res.headers.get('x-restli-id') ?? undefined;
    return { outcome: 'PUBLISHED', providerPostId: id };
  }

  async fetchAccountMetrics(input: AnalyticsInput): Promise<MetricSample[]> {
    const measuredAt = new Date();
    const headers = {
      authorization: `Bearer ${input.accessToken}`,
      'LinkedIn-Version': this.apiVersion,
      'X-Restli-Protocol-Version': '2.0.0',
    };
    if (input.accountType !== 'ORGANIZATION') {
      // Member analytics are not available through the public API for this app.
      return [];
    }
    const out: MetricSample[] = [];
    try {
      const res = await httpJson<any>(
        withQuery('https://api.linkedin.com/rest/organizationalEntityFollowerStatistics', {
          q: 'organizationalEntity',
          organizationalEntity: `urn:li:organization:${input.externalAccountId}`,
        }),
        { provider: 'LinkedIn', headers },
      );
      const total = res.data?.elements?.[0]?.followerCountsByAssociationType ?? res.data?.elements?.[0]?.followerCounts;
      const value = Number(total?.organicFollowerCount ?? total);
      if (Number.isFinite(value)) {
        out.push({ metricName: 'followers', value, periodStart: input.from, periodEnd: input.to, measuredAt, source: 'linkedin:follower_statistics' });
      }
    } catch {
      // Requires approved organization analytics access.
    }
    return out;
  }
}
