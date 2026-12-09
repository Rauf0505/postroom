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
import { ProviderError } from './types';

export interface TikTokCreatorInfo {
  creatorAvatarUrl?: string;
  creatorUsername?: string;
  creatorNickname?: string;
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSec?: number;
}

function tiktokFailure(code: string, message: string, httpStatus?: number): ProviderError {
  let category: ProviderError['category'] = 'PROVIDER_ERROR';
  if (['access_token_invalid', 'token_expired', 'invalid_token'].includes(code)) category = 'AUTH';
  else if (['scope_not_authorized', 'unaudited_client_can_only_post_to_private_accounts', 'privacy_level_option_mismatch'].includes(code) || code.includes('permission')) {
    category = ['privacy_level_option_mismatch', 'unaudited_client_can_only_post_to_private_accounts'].includes(code) ? 'VALIDATION' : 'PERMISSION';
  } else if (code === 'privacy_level_option_mismatch' || code.includes('invalid') || code.includes('mismatch') || code.includes('too_long')) category = 'VALIDATION';
  else if (code === 'rate_limit_exceeded' || code === 'spam_risk_too_many_posts' || code === 'reached_active_user_cap') category = 'RATE_LIMIT';
  const retryable = category === 'RATE_LIMIT' || (httpStatus !== undefined && httpStatus >= 500);
  return new ProviderError(message || code, category, retryable, httpStatus);
}

function ensureTikTokOk(res: any, httpStatus = 200): void {
  const code = res?.error?.code;
  if (code && code !== 'ok') throw tiktokFailure(String(code), String(res?.error?.message ?? code), httpStatus);
}

const SCOPES = ['user.info.basic', 'user.info.stats', 'video.publish'];

/**
 * TikTok via Login Kit and the Content Posting API.
 *
 * Documented surface (verify at developers.tiktok.com):
 * - Authorize: https://www.tiktok.com/v2/auth/authorize/ (PKCE supported)
 * - Token: POST https://open.tiktokapis.com/v2/oauth/token/
 * - User info: GET https://open.tiktokapis.com/v2/user/info/
 * - Creator info: POST /v2/post/publish/creator_info/query/
 * - Direct post: POST /v2/post/publish/video/init/ or /v2/post/publish/content/init/
 * - Status: POST /v2/post/publish/status/fetch/
 *
 * Direct public posting requires an approved audit. Until then the app can
 * only use permitted flows (e.g. upload to inbox/draft) and must not claim a
 * post was published. The composer collects the required privacy, interaction
 * and brand-content disclosures before publishing.
 */
export class TikTokAdapter implements ProviderAdapter {
  readonly provider = 'TIKTOK' as const;
  private readonly base = 'https://open.tiktokapis.com';

  constructor(private readonly creds: ProviderCredentials) {}

  isConfigured(): boolean {
    return Boolean(this.creds.clientId && this.creds.clientSecret && this.creds.redirectUri);
  }

  getAuthorizationUrl({ state, codeChallenge }: AuthorizationParams): string {
    if (!this.isConfigured()) throw new Error('TikTok is not configured.');
    return withQuery('https://www.tiktok.com/v2/auth/authorize/', {
      client_key: this.creds.clientId,
      scope: SCOPES.join(','),
      response_type: 'code',
      redirect_uri: this.creds.redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallenge ? 'S256' : undefined,
    });
  }

  async exchangeCode(code: string, codeVerifier?: string): Promise<OAuthTokens> {
    const res = await httpJson<any>(`${this.base}/v2/oauth/token/`, {
      provider: 'TikTok',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        client_key: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: this.creds.redirectUri,
        code_verifier: codeVerifier,
      }),
    });
    return {
      accessToken: res.data.access_token,
      refreshToken: res.data.refresh_token,
      expiresAt: res.data.expires_in ? new Date(Date.now() + res.data.expires_in * 1000) : undefined,
      scopes: String(res.data.scope ?? '').split(',').filter(Boolean),
      tokenType: 'Bearer',
      raw: { openId: res.data.open_id },
    };
  }

  async refresh(tokens: OAuthTokens): Promise<OAuthTokens> {
    if (!tokens.refreshToken) throw new Error('TikTok token cannot be refreshed without a refresh token.');
    const res = await httpJson<any>(`${this.base}/v2/oauth/token/`, {
      provider: 'TikTok',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        client_key: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
      }),
    });
    return {
      accessToken: res.data.access_token,
      refreshToken: res.data.refresh_token ?? tokens.refreshToken,
      expiresAt: res.data.expires_in ? new Date(Date.now() + res.data.expires_in * 1000) : undefined,
      scopes: String(res.data.scope ?? '').split(',').filter(Boolean),
      tokenType: 'Bearer',
    };
  }

  async revoke(tokens: OAuthTokens): Promise<void> {
    await httpJson(`${this.base}/v2/oauth/revoke/`, {
      provider: 'TikTok',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formEncode({ client_key: this.creds.clientId, client_secret: this.creds.clientSecret, token: tokens.accessToken }),
    });
  }

  async discoverAccounts(tokens: OAuthTokens): Promise<DiscoveredAccount[]> {
    const res = await httpJson<any>(
      withQuery(`${this.base}/v2/user/info/`, { fields: 'open_id,union_id,avatar_url,display_name' }),
      { provider: 'TikTok', headers: { authorization: `Bearer ${tokens.accessToken}` } },
    );
    const user = res.data?.data?.user;
    if (!user?.open_id) return [];
    return [
      {
        externalAccountId: String(user.open_id),
        name: String(user.display_name ?? 'TikTok account'),
        type: 'CREATOR',
        avatarUrl: user.avatar_url,
      },
    ];
  }

  async validate(tokens: OAuthTokens, externalAccountId: string): Promise<ValidateResult> {
    try {
      const accounts = await this.discoverAccounts(tokens);
      const match = accounts.find((a) => a.externalAccountId === externalAccountId);
      return match
        ? { ok: true, accountName: match.name, expiresAt: tokens.expiresAt, scopes: tokens.scopes }
        : { ok: false, detail: 'Account not returned by TikTok.' };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : 'Validation failed' };
    }
  }

  async queryCreatorInfo(accessToken: string): Promise<TikTokCreatorInfo> {
    const res = await httpJson<any>(`${this.base}/v2/post/publish/creator_info/query/`, {
      provider: 'TikTok',
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json; charset=UTF-8' },
    });
    ensureTikTokOk(res);
    const data = res.data?.data ?? {};
    return {
      creatorAvatarUrl: data.creator_avatar_url,
      creatorUsername: data.creator_username,
      creatorNickname: data.creator_nickname,
      privacyLevelOptions: Array.isArray(data.privacy_level_options) ? data.privacy_level_options.map(String) : [],
      commentDisabled: Boolean(data.comment_disabled),
      duetDisabled: Boolean(data.duet_disabled),
      stitchDisabled: Boolean(data.stitch_disabled),
      maxVideoPostDurationSec: typeof data.max_video_post_duration_sec === 'number' ? data.max_video_post_duration_sec : undefined,
    };
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const settings = input.settings;
    const privacy = String(settings.tiktokPrivacy ?? '');
    if (!privacy) throw new ProviderError('TikTok requires an explicit privacy level before publishing.', 'VALIDATION', false);

    const creatorInfo = await this.queryCreatorInfo(input.accessToken);
    if (!creatorInfo.privacyLevelOptions.length) {
      throw new ProviderError('TikTok did not return any available privacy options for this creator.', 'PERMISSION', false);
    }
    if (!creatorInfo.privacyLevelOptions.includes(privacy)) {
      throw new ProviderError(
        `TikTok privacy level is not available for this creator. Available: ${creatorInfo.privacyLevelOptions.join(', ')}`,
        'VALIDATION',
        false,
      );
    }
    if (settings.tiktokConsent !== true) {
      throw new ProviderError('Explicit creator consent is required before sending content to TikTok.', 'VALIDATION', false);
    }

    const postInfo = {
      title: input.caption.slice(0, 2200),
      privacy_level: privacy,
      disable_comment: Boolean(settings.tiktokDisableComment) || creatorInfo.commentDisabled,
      disable_duet: Boolean(settings.tiktokDisableDuet) || creatorInfo.duetDisabled,
      disable_stitch: Boolean(settings.tiktokDisableStitch) || creatorInfo.stitchDisabled,
      brand_content_toggle: Boolean(settings.tiktokBrandContent),
      brand_organic_toggle: Boolean(settings.tiktokYourBrand),
    };
    const first = input.media[0];
    if (!first) throw new ProviderError('TikTok needs at least one media file.', 'VALIDATION', false);

    if (first.kind === 'VIDEO') {
      const res = await httpJson<any>(`${this.base}/v2/post/publish/video/init/`, {
        provider: 'TikTok',
        method: 'POST',
        headers: { authorization: `Bearer ${input.accessToken}`, 'content-type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ post_info: postInfo, source_info: { source: 'PULL_FROM_URL', video_url: first.url } }),
      });
      ensureTikTokOk(res);
      const publishId = String(res.data?.data?.publish_id ?? '');
      if (!publishId) throw new ProviderError('TikTok accepted the request but did not return a publish id.', 'UNKNOWN', false);
      return { outcome: 'PROCESSING', providerUploadId: publishId, detail: 'TikTok is downloading and processing the video.' };
    }

    const res = await httpJson<any>(`${this.base}/v2/post/publish/content/init/`, {
      provider: 'TikTok',
      method: 'POST',
      headers: { authorization: `Bearer ${input.accessToken}`, 'content-type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        post_info: { ...postInfo, description: input.caption.slice(0, 2200) },
        source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: input.media.slice(0, 35).map((m) => m.url) },
        post_mode: 'DIRECT_POST',
        media_type: 'PHOTO',
      }),
    });
    ensureTikTokOk(res);
    const publishId = String(res.data?.data?.publish_id ?? '');
    if (!publishId) throw new ProviderError('TikTok accepted the request but did not return a publish id.', 'UNKNOWN' as any, false);
    return { outcome: 'PROCESSING', providerUploadId: publishId, detail: 'TikTok is processing the photo post.' };
  }

  async checkPublishStatus(input: PublishInput): Promise<PublishResult> {
    if (!input.providerUploadId) return { outcome: 'PROCESSING', detail: 'No TikTok publish id.' };
    const res = await httpJson<any>(`${this.base}/v2/post/publish/status/fetch/`, {
      provider: 'TikTok',
      method: 'POST',
      headers: { authorization: `Bearer ${input.accessToken}`, 'content-type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ publish_id: input.providerUploadId }),
    });
    ensureTikTokOk(res);
    const status = res.data?.data?.status;
    if (status === 'PUBLISH_COMPLETE') return { outcome: 'PUBLISHED', providerUploadId: input.providerUploadId };
    if (status === 'FAILED') {
      throw new ProviderError(`TikTok publish failed: ${res.data?.data?.fail_reason ?? 'unknown reason'}`, 'PROVIDER_ERROR', false);
    }
    if (status === 'SEND_TO_USER_INBOX') return { outcome: 'AWAITING_USER_ACTION', providerUploadId: input.providerUploadId, detail: 'Sent to the creator inbox for review.' };
    return { outcome: 'PROCESSING', providerUploadId: input.providerUploadId, detail: `TikTok status: ${status ?? 'waiting'}` };
  }

  async fetchAccountMetrics(input: AnalyticsInput): Promise<MetricSample[]> {
    const res = await httpJson<any>(
      withQuery(`${this.base}/v2/user/info/`, { fields: 'follower_count,following_count,likes_count,video_count' }),
      { provider: 'TikTok', headers: { authorization: `Bearer ${input.accessToken}` } },
    );
    const user = res.data?.data?.user ?? {};
    const measuredAt = new Date();
    const out: MetricSample[] = [];
    const push = (metricName: string, raw: unknown, source: string) => {
      const value = Number(raw);
      if (Number.isFinite(value)) {
        out.push({ metricName, value, periodStart: input.from, periodEnd: input.to, measuredAt, source });
      }
    };
    push('followers', user.follower_count, 'tiktok:user_info');
    push('likes_total', user.likes_count, 'tiktok:user_info');
    push('posts_total', user.video_count, 'tiktok:user_info');
    // TikTok's public API exposes limited per-post analytics; nothing is invented here.
    return out;
  }
}
