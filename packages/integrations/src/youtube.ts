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
import { fetchBytes, formEncode, httpJson, withQuery } from './http';

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

const MAX_VIDEO_BYTES = 256 * 1024 * 1024;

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
    await httpJson(withQuery('https://oauth2.googleapis.com/revoke', { token: tokens.accessToken }), {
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
    if (!media) throw new Error('YouTube accepts video uploads only.');
    const title = input.title?.trim();
    if (!title) throw new Error('YouTube requires a video title.');
    const privacy = String(input.settings.youtubePrivacy ?? 'private');
    const madeForKids = Boolean(input.settings.youtubeMadeForKids ?? false);

    const { bytes, contentType } = await fetchBytes(media.url, MAX_VIDEO_BYTES);
    const init = await fetch(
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
          snippet: { title: title.slice(0, 100), description: input.caption.slice(0, 5000), categoryId: '22' },
          status: { privacyStatus: privacy, selfDeclaredMadeForKids: madeForKids },
        }),
      },
    );
    if (!init.ok) {
      throw new Error(`YouTube upload initialization failed (HTTP ${init.status}). Check quota and scopes.`);
    }
    const location = init.headers.get('location');
    if (!location) throw new Error('YouTube did not return a resumable upload URL.');

    const upload = await fetch(location, {
      method: 'PUT',
      headers: { 'content-type': contentType || 'video/mp4', 'content-length': String(bytes.byteLength) },
      body: bytes,
    });
    if (!upload.ok) {
      const text = await upload.text().catch(() => '');
      throw new Error(`YouTube upload failed (HTTP ${upload.status}): ${text.slice(0, 300)}`);
    }
    const video = (await upload.json()) as { id: string };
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
    if (!status) return { outcome: 'PUBLISHED', providerPostId: input.providerPostId };
    if (status.uploadStatus === 'failed' || status.uploadStatus === 'rejected') {
      throw new Error(`YouTube rejected the upload: ${status.failureReason ?? status.rejectionReason ?? 'unknown'}`);
    }
    if (status.uploadStatus === 'processed' || status.uploadStatus === 'uploaded') {
      return { outcome: 'PUBLISHED', providerPostId: input.providerPostId };
    }
    return { outcome: 'PROCESSING', providerPostId: input.providerPostId, detail: `Upload status: ${status.uploadStatus}` };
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
