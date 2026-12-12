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
  ProviderError,
  ValidateResult,
} from './types';
import { fetchBytes, formEncode, httpJson, withQuery } from './http';

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

const MAX_VIDEO_BYTES = 256 * 1024 * 1024;
const PRIVACY_LEVELS = ['private', 'unlisted', 'public'] as const;
const RATE_LIMIT_REASONS = new Set([
  'quotaExceeded',
  'dailyLimitExceeded',
  'userRateLimitExceeded',
  'rateLimitExceeded',
  'uploadLimitExceeded',
  'dailyUploadLimitExceeded',
  'storageQuotaExceeded',
]);

function safeDetail(message: string): string {
  return message
    .replace(/access_token=[^&\s]+/gi, 'access_token=[redacted]')
    .replace(/client_secret=[^&\s]+/gi, 'client_secret=[redacted]')
    .replace(/refresh_token=[^&\s]+/gi, 'refresh_token=[redacted]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[redacted]')
    .slice(0, 500);
}

async function throwGoogleError(res: Response, stage: string): Promise<never> {
  const text = await res.text().catch(() => '');
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  const err = data?.error;
  const reason = String(err?.errors?.[0]?.reason ?? err?.status ?? err?.code ?? '');
  const detail = safeDetail(String(err?.message ?? err?.errors?.[0]?.message ?? err ?? ''));
  const status = res.status;
  let category: ProviderError['category'] = 'PROVIDER_ERROR';
  if (status === 401) category = 'AUTH';
  else if (status === 429 || RATE_LIMIT_REASONS.has(reason)) category = 'RATE_LIMIT';
  else if (status === 403 || status === 402) category = 'PERMISSION';
  else if (status === 400 || status === 404 || status === 422) category = 'VALIDATION';

  const retryable = category === 'RATE_LIMIT' || status === 429 || status >= 500 || status === 408;
  const retryAfterSeconds = Number(res.headers.get('retry-after')) || undefined;
  const providerRequestId = res.headers.get('x-goog-request-id') ?? res.headers.get('x-guploader-uploadid') ?? undefined;
  const prefix = `YouTube ${stage} failed (HTTP ${status})`;
  const suffix = [reason, detail].filter(Boolean).join(': ');
  throw new ProviderError(suffix ? `${prefix}: ${safeDetail(suffix)}` : prefix, category, retryable, status, retryAfterSeconds, providerRequestId);
}

/**
 * YouTube via Google OAuth, YouTube Data API v3 and YouTube Analytics API.
 *
 * Documented surface (verify at developers.google.com/youtube):
 * - Authorize: https://accounts.google.com/o/oauth2/v2/auth (access_type=offline, prompt=consent)
 * - Token: POST https://oauth2.googleapis.com/token
 * - Channels: GET https://www.googleapis.com/youtube/v3/channels?mine=true
 * - Upload: POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable
 * - Analytics: GET https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE
 *
 * Video only. Public uploads may require channel verification; each upload
 * consumes Google API quota. Analytics needs yt-analytics.readonly and access
 * to the channel.
 */
export class YouTubeAdapter implements ProviderAdapter {
  readonly provider = 'YOUTUBE' as const;

  constructor(private readonly creds: ProviderCredentials) {}

  isConfigured(): boolean {
    return Boolean(this.creds.clientId && this.creds.clientSecret && this.creds.redirectUri);
  }

  getAuthorizationUrl({ state, codeChallenge, forceConsent }: AuthorizationParams): string {
    if (!this.isConfigured()) throw new Error('YouTube is not configured.');
    return withQuery('https://accounts.google.com/o/oauth2/v2/auth', {
      client_id: this.creds.clientId,
      redirect_uri: this.creds.redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      state,
      access_type: 'offline',
      prompt: forceConsent ? 'consent' : 'select_account',
      include_granted_scopes: true,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallenge ? 'S256' : undefined,
    });
  }

  async exchangeCode(code: string, codeVerifier?: string): Promise<OAuthTokens> {
    const res = await httpJson<any>('https://oauth2.googleapis.com/token', {
      provider: 'Google',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        code,
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        redirect_uri: this.creds.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      }),
    });
    return {
      accessToken: res.data.access_token,
      refreshToken: res.data.refresh_token,
      expiresAt: res.data.expires_in ? new Date(Date.now() + res.data.expires_in * 1000) : undefined,
      scopes: String(res.data.scope ?? '').split(' ').filter(Boolean),
      tokenType: res.data.token_type ?? 'Bearer',
    };
  }

  async refresh(tokens: OAuthTokens): Promise<OAuthTokens> {
    if (!tokens.refreshToken) throw new Error('YouTube access expired and no refresh token is stored. Reconnect the account.');
    const res = await httpJson<any>('https://oauth2.googleapis.com/token', {
      provider: 'Google',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        refresh_token: tokens.refreshToken,
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        grant_type: 'refresh_token',
      }),
    });
    return {
      ...tokens,
      accessToken: res.data.access_token,
      expiresAt: res.data.expires_in ? new Date(Date.now() + res.data.expires_in * 1000) : undefined,
    };
  }

  async revoke(tokens: OAuthTokens): Promise<void> {
    const token = tokens.refreshToken ?? tokens.accessToken;
    await httpJson(withQuery('https://oauth2.googleapis.com/revoke', { token }), {
      provider: 'Google',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
  }

  async discoverAccounts(tokens: OAuthTokens): Promise<DiscoveredAccount[]> {
    const res = await httpJson<any>(
      withQuery('https://www.googleapis.com/youtube/v3/channels', { part: 'snippet,statistics', mine: 'true' }),
      { provider: 'YouTube', headers: { authorization: `Bearer ${tokens.accessToken}` } },
    );
    return (res.data.items ?? []).map((ch: any) => ({
      externalAccountId: String(ch.id),
      name: String(ch.snippet?.title ?? 'YouTube channel'),
      type: 'CHANNEL',
      avatarUrl: ch.snippet?.thumbnails?.default?.url,
      metadata: { customUrl: ch.snippet?.customUrl ?? '' },
    }));
  }

  async validate(tokens: OAuthTokens, externalAccountId: string): Promise<ValidateResult> {
    try {
      const accounts = await this.discoverAccounts(tokens);
      const match = accounts.find((a) => a.externalAccountId === externalAccountId);
      return match
        ? { ok: true, accountName: match.name, expiresAt: tokens.expiresAt, scopes: tokens.scopes }
        : { ok: false, detail: 'Channel not returned by YouTube.' };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : 'Validation failed' };
    }
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const media = input.media.find((m) => m.kind === 'VIDEO');
    if (!media) throw new ProviderError('YouTube accepts video uploads only.', 'VALIDATION', false);
    const title = input.title?.trim();
    if (!title) throw new ProviderError('YouTube requires a video title.', 'VALIDATION', false);
    if (title.length > 100) throw new ProviderError('YouTube video titles are limited to 100 characters.', 'VALIDATION', false);

    const requestedPrivacy = String(input.settings.youtubePrivacy ?? 'private');
    if (!(PRIVACY_LEVELS as readonly string[]).includes(requestedPrivacy)) {
      throw new ProviderError('YouTube privacy must be private, unlisted, or public.', 'VALIDATION', false);
    }
    const privacy = requestedPrivacy as (typeof PRIVACY_LEVELS)[number];
    const madeForKids = Boolean(input.settings.youtubeMadeForKids ?? false);

    const { bytes, contentType } = await fetchBytes(media.url, MAX_VIDEO_BYTES);
    let init: Response;
    try {
      init = await fetch(
        withQuery('https://www.googleapis.com/upload/youtube/v3/videos', {
          uploadType: 'resumable',
          part: 'snippet,status',
        }),
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${input.accessToken}`,
            'content-type': 'application/json',
            'x-upload-content-type': contentType || 'video/mp4',
            'x-upload-content-length': String(bytes.byteLength),
          },
          body: JSON.stringify({
            snippet: { title, description: input.caption.slice(0, 5000), categoryId: '22' },
            status: { privacyStatus: privacy, selfDeclaredMadeForKids: madeForKids },
          }),
        },
      );
    } catch {
      throw new ProviderError('Network error initializing YouTube upload; remote result requires reconciliation.', 'NETWORK', true);
    }
    if (!init.ok) await throwGoogleError(init, 'upload initialization');
    const location = init.headers.get('location');
    if (!location) throw new ProviderError('YouTube did not return a resumable upload URL.', 'PROVIDER_ERROR', false);

    let upload: Response;
    try {
      upload = await fetch(location, {
        method: 'PUT',
        headers: { 'content-type': contentType || 'video/mp4', 'content-length': String(bytes.byteLength) },
        body: bytes,
      });
    } catch {
      throw new ProviderError('Network error uploading to YouTube; remote result requires reconciliation.', 'NETWORK', true);
    }
    if (!upload.ok) await throwGoogleError(upload, 'upload');

    let video: { id?: string };
    try {
      video = (await upload.json()) as { id?: string };
    } catch {
      throw new ProviderError('YouTube returned an unreadable upload response; remote result requires reconciliation.', 'UNKNOWN', false);
    }
    if (!video.id) throw new ProviderError('YouTube returned no video id; remote result requires reconciliation.', 'UNKNOWN', false);
    return {
      outcome: 'PROCESSING',
      providerPostId: video.id,
      detail: 'Uploaded. YouTube is processing the video; privacy applies once processed.',
    };
  }

  async checkPublishStatus(input: PublishInput): Promise<PublishResult> {
    if (!input.providerPostId) return { outcome: 'PROCESSING', detail: 'No video id.' };
    const res = await httpJson<any>(
      withQuery('https://www.googleapis.com/youtube/v3/videos', { part: 'status', id: input.providerPostId }),
      { provider: 'YouTube', headers: { authorization: `Bearer ${input.accessToken}` } },
    );
    const status = res.data.items?.[0]?.status;
    if (!status) return { outcome: 'PROCESSING', providerPostId: input.providerPostId, detail: 'Waiting for YouTube status.' };
    if (status.uploadStatus === 'failed' || status.uploadStatus === 'rejected') {
      const reason = safeDetail(String(status.failureReason ?? status.rejectionReason ?? 'unknown'));
      throw new ProviderError(`YouTube rejected the upload: ${reason}`, 'VALIDATION', false);
    }
    if (status.uploadStatus === 'processed') {
      return { outcome: 'PUBLISHED', providerPostId: input.providerPostId };
    }
    return { outcome: 'PROCESSING', providerPostId: input.providerPostId, detail: `Upload status: ${status.uploadStatus ?? 'unknown'}` };
  }

  async fetchAccountMetrics(input: AnalyticsInput): Promise<MetricSample[]> {
    const out: MetricSample[] = [];
    const measuredAt = new Date();
    try {
      const ch = await httpJson<any>(
        withQuery('https://www.googleapis.com/youtube/v3/channels', {
          part: 'statistics',
          id: input.externalAccountId,
        }),
        { provider: 'YouTube', headers: { authorization: `Bearer ${input.accessToken}` } },
      );
      const stats = ch.data.items?.[0]?.statistics;
      if (stats) {
        const push = (name: string, raw: unknown, source: string) => {
          const value = Number(raw);
          if (Number.isFinite(value)) {
            out.push({ metricName: name, value, periodStart: input.from, periodEnd: input.to, measuredAt, source });
          }
        };
        push('followers', stats.subscriberCount, 'youtube:channels.statistics');
        push('views_total', stats.viewCount, 'youtube:channels.statistics');
        push('posts_total', stats.videoCount, 'youtube:channels.statistics');
      }
    } catch {
      // unavailable
    }
    const startDate = input.from.toISOString().slice(0, 10);
    const endDate = input.to.toISOString().slice(0, 10);
    try {
      const res = await httpJson<any>(
        withQuery('https://youtubeanalytics.googleapis.com/v2/reports', {
          ids: 'channel==MINE',
          startDate,
          endDate,
          metrics: 'views,estimatedMinutesWatched,subscribersGained',
          dimensions: 'day',
        }),
        { provider: 'YouTube Analytics', headers: { authorization: `Bearer ${input.accessToken}` } },
      );
      for (const row of res.data.rows ?? []) {
        const [day, views, minutes, subs] = row;
        const end = new Date(`${day}T00:00:00Z`);
        const start = new Date(end.getTime() - 24 * 3600 * 1000);
        const src = 'youtube_analytics:channel';
        if (views !== undefined) out.push({ metricName: 'views', value: Number(views), periodStart: start, periodEnd: end, measuredAt, source: src });
        if (minutes !== undefined) out.push({ metricName: 'watch_minutes', value: Number(minutes), periodStart: start, periodEnd: end, measuredAt, source: src });
        if (subs !== undefined) out.push({ metricName: 'subscribers_gained', value: Number(subs), periodStart: start, periodEnd: end, measuredAt, source: src });
      }
    } catch {
      // Analytics API access is separate; mark unavailable.
    }
    return out;
  }
}
