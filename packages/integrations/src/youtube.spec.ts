import { YouTubeAdapter } from './youtube';
import type { PublishInput } from './types';

const REQUIRED_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

const REDIRECT_URI = 'https://postroom-nu.vercel.app/api/v1/oauth/youtube/callback';

function adapter(): YouTubeAdapter {
  return new YouTubeAdapter({ clientId: 'test-client-id', clientSecret: 'test-client-secret', redirectUri: REDIRECT_URI });
}

function publishInput(overrides: Partial<PublishInput> = {}): PublishInput {
  return {
    accessToken: 'test-access-token',
    externalAccountId: 'test-channel-id',
    accountType: 'CHANNEL',
    destination: 'FEED',
    caption: 'Test description',
    title: 'Test video',
    media: [{ url: 'https://media.example/video.mp4', mimeType: 'video/mp4', kind: 'VIDEO' }],
    settings: { youtubePrivacy: 'private', youtubeMadeForKids: false },
    ...overrides,
  };
}

function jsonResponse(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' }, ...init });
}

describe('YouTube OAuth + publishing', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('is configured only with server-side Google credentials + exact redirect URI', () => {
    expect(adapter().isConfigured()).toBe(true);
    expect(new YouTubeAdapter({ clientId: '', clientSecret: '', redirectUri: '' }).isConfigured()).toBe(false);
  });

  it('requests all required scopes, offline access, consent, PKCE S256, state + exact production callback', () => {
    const url = new URL(adapter().getAuthorizationUrl({ state: 'single-use-state', codeChallenge: 'pkce-challenge', forceConsent: true }));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('test-client-id');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')?.split(' ')).toEqual(REQUIRED_SCOPES);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('code_challenge')).toBe('pkce-challenge');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('single-use-state');
    expect(url.toString()).not.toContain('test-client-secret');
  });

  it('exchanges the authorization code server-side + returns provider tokens for encrypted storage', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: 'provider-access-token',
        refresh_token: 'provider-refresh-token',
        expires_in: 3600,
        scope: REQUIRED_SCOPES.join(' '),
        token_type: 'Bearer',
      }),
    );
    const tokens = await adapter().exchangeCode('authorization-code', 'pkce-verifier');
    expect(tokens.accessToken).toBe('provider-access-token');
    expect(tokens.refreshToken).toBe('provider-refresh-token');
    expect(tokens.scopes).toEqual(REQUIRED_SCOPES);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/x-www-form-urlencoded' });
    const body = new URLSearchParams(String(init.body));
    expect(body.get('code')).toBe('authorization-code');
    expect(body.get('code_verifier')).toBe('pkce-verifier');
    expect(body.get('client_id')).toBe('test-client-id');
    expect(body.get('client_secret')).toBe('test-client-secret');
    expect(body.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(body.get('grant_type')).toBe('authorization_code');
  });

  it('interprets Google expires_in as seconds + returns a JavaScript millisecond Date for persistence', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: 'test-access', expires_in: 3600, scope: REQUIRED_SCOPES.join(' ') }));
    const before = Date.now();
    const tokens = await adapter().exchangeCode('authorization-code');
    const after = Date.now();
    expect(tokens.expiresAt).toBeInstanceOf(Date);
    expect(tokens.expiresAt?.getTime()).toBeGreaterThanOrEqual(before + 3600 * 1000);
    expect(tokens.expiresAt?.getTime()).toBeLessThanOrEqual(after + 3600 * 1000);
    expect(tokens.expiresAt?.getTime()).not.toBe(before + 3600); // not Unix seconds / raw milliseconds
  });

  it('refreshes access tokens without requiring re-consent while preserving the existing refresh token', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: 'new-access-token', expires_in: 3600 }));
    const refreshed = await adapter().refresh?.({
      accessToken: 'old-access-token',
      refreshToken: 'existing-refresh-token',
      scopes: REQUIRED_SCOPES,
    });
    expect(refreshed?.accessToken).toBe('new-access-token');
    expect(refreshed?.refreshToken).toBe('existing-refresh-token');
    const body = new URLSearchParams(String(fetchMock.mock.calls[0][1].body));
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('existing-refresh-token');
    expect(body.get('client_secret')).toBe('test-client-secret');
  });

  it('revokes the refresh token when available + otherwise the access token', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({}));
    await adapter().revoke?.({ accessToken: 'test-access-token', refreshToken: 'test-refresh-token', scopes: REQUIRED_SCOPES });
    let revokedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(revokedUrl.origin + revokedUrl.pathname).toBe('https://oauth2.googleapis.com/revoke');
    expect(revokedUrl.searchParams.get('token')).toBe('test-refresh-token');

    fetchMock.mockClear();
    await adapter().revoke?.({ accessToken: 'test-access-token', scopes: REQUIRED_SCOPES });
    revokedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(revokedUrl.searchParams.get('token')).toBe('test-access-token');
  });

  it('discovers + returns real YouTube channels for selection + validation', async () => {
    const items = [
      { id: 'channel-1', snippet: { title: 'Channel One', customUrl: '@channel-one', thumbnails: { default: { url: 'https://img.example/1.jpg' } } }, statistics: {} },
      { id: 'channel-2', snippet: { title: 'Channel Two' }, statistics: {} },
    ];
    fetchMock.mockImplementation(async () => jsonResponse({ items }));
    const accounts = await adapter().discoverAccounts({ accessToken: 'test-access-token', scopes: REQUIRED_SCOPES });
    expect(accounts.map((a) => [a.externalAccountId, a.name, a.type])).toEqual([
      ['channel-1', 'Channel One', 'CHANNEL'],
      ['channel-2', 'Channel Two', 'CHANNEL'],
    ]);
    expect((await adapter().validate({ accessToken: 'test-access-token', scopes: REQUIRED_SCOPES }, 'channel-2')).ok).toBe(true);
    expect((await adapter().validate({ accessToken: 'test-access-token', scopes: REQUIRED_SCOPES }, 'missing')).ok).toBe(false);
  });

  it('starts resumable upload + publishes no claim until processing check + sends required video metadata', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(Buffer.from('test video bytes'), { status: 200, headers: { 'content-type': 'video/mp4' } }))
      .mockResolvedValueOnce(jsonResponse({}, { headers: { 'content-type': 'application/json', location: 'https://upload.example/resumable-session' } }))
      .mockResolvedValueOnce(jsonResponse({ id: 'youtube-video-id' }));

    const result = await adapter().publish(
      publishInput({
        title: '  Private test title  ',
        caption: 'Test description',
        settings: { youtubePrivacy: 'unlisted', youtubeMadeForKids: true },
      }),
    );
    expect(result.outcome).toBe('PROCESSING');
    expect(result.providerPostId).toBe('youtube-video-id');
    expect(result.outcome).not.toBe('PUBLISHED');

    expect(String(fetchMock.mock.calls[0][0])).toBe('https://media.example/video.mp4');
    const [initUrl, initRequest] = fetchMock.mock.calls[1];
    const parsedUrl = new URL(String(initUrl));
    expect(parsedUrl.origin + parsedUrl.pathname).toBe('https://www.googleapis.com/upload/youtube/v3/videos');
    expect(parsedUrl.searchParams.get('uploadType')).toBe('resumable');
    expect(parsedUrl.searchParams.get('part')).toBe('snippet,status');
    expect(initRequest.method).toBe('POST');
    expect(initRequest.headers.authorization).toBe('Bearer test-access-token');
    expect(initRequest.headers['content-type']).toBe('application/json');
    expect(initRequest.headers['x-upload-content-type']).toBe('video/mp4');
    expect(initRequest.headers['x-upload-content-length']).toBe(String(Buffer.byteLength('test video bytes')));
    expect(JSON.parse(String(initRequest.body))).toEqual({
      snippet: { title: 'Private test title', description: 'Test description', categoryId: '22' },
      status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: true },
    });

    const [uploadUrl, uploadRequest] = fetchMock.mock.calls[2];
    expect(uploadUrl).toBe('https://upload.example/resumable-session');
    expect(uploadRequest.method).toBe('PUT');
    expect(uploadRequest.headers['content-type']).toBe('video/mp4');
    expect(uploadRequest.headers['content-length']).toBe(String(Buffer.byteLength('test video bytes')));
  });

  it.each(['private', 'unlisted', 'public'])('allows YouTube privacy %s', async (youtubePrivacy) => {
    fetchMock
      .mockResolvedValueOnce(new Response(Buffer.from('x'), { status: 200, headers: { 'content-type': 'video/mp4' } }))
      .mockResolvedValueOnce(jsonResponse({}, { headers: { location: 'https://upload.example/session' } }))
      .mockResolvedValueOnce(jsonResponse({ id: 'video-id' }));
    await adapter().publish(publishInput({ settings: { youtubePrivacy, youtubeMadeForKids: false } }));
    const initRequest = fetchMock.mock.calls[1][1];
    expect(JSON.parse(String(initRequest.body)).status.privacyStatus).toBe(youtubePrivacy);
  });

  it('rejects missing/overlong titles, invalid privacy, non-video media + no title truncation', async () => {
    await expect(adapter().publish(publishInput({ title: '' }))).rejects.toMatchObject({ category: 'VALIDATION' });
    await expect(adapter().publish(publishInput({ title: undefined }))).rejects.toMatchObject({ category: 'VALIDATION' });
    await expect(adapter().publish(publishInput({ title: 'x'.repeat(101) }))).rejects.toMatchObject({ category: 'VALIDATION' });
    await expect(adapter().publish(publishInput({ settings: { youtubePrivacy: 'friends' } }))).rejects.toMatchObject({ category: 'VALIDATION' });
    await expect(
      adapter().publish(publishInput({ media: [{ url: 'https://media.example/photo.jpg', mimeType: 'image/jpeg', kind: 'IMAGE' }] })),
    ).rejects.toMatchObject({ category: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('surfaces sanitized provider-side + quota errors without leaking raw responses', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(Buffer.from('x'), { status: 200, headers: { 'content-type': 'video/mp4' } }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              message: 'Daily Limit Exceeded. client_secret=do-not-print access_token=do-not-print',
              errors: [{ reason: 'quotaExceeded', message: 'Daily upload quota exceeded' }],
            },
          },
          { status: 403 },
        ),
      );
    let caught: any;
    try {
      await adapter().publish(publishInput());
    } catch (err) {
      caught = err;
    }
    expect(caught?.name).toBe('ProviderError');
    expect(caught?.category).toBe('RATE_LIMIT');
    expect(caught?.httpStatus).toBe(403);
    expect(caught?.message).toContain('quotaExceeded');
    expect(caught?.message).not.toContain('do-not-print');
    expect(caught?.message).not.toContain('test-client-secret');
    expect(caught?.message).not.toContain('test-access-token');
  });

  it('surfaces upload rejection + failure + provider request ids for reconciliation where appropriate', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(Buffer.from('x'), { status: 200, headers: { 'content-type': 'video/mp4' } }))
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'Invalid video format' } }, { status: 400, headers: { 'x-goog-request-id': 'request-1' } }));
    await expect(adapter().publish(publishInput())).rejects.toMatchObject({
      category: 'VALIDATION',
      httpStatus: 400,
      providerRequestId: 'request-1',
    });
  });

  it.each([
    ['uploaded', 'PROCESSING'],
    ['processing', 'PROCESSING'],
    ['deleted', 'PROCESSING'],
    ['unknown', 'PROCESSING'],
    ['processed', 'PUBLISHED'],
  ])('maps YouTube uploadStatus=%s to %s', async (uploadStatus, outcome) => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [{ status: { uploadStatus } }] }));
    const result = await adapter().checkPublishStatus?.(publishInput({ providerPostId: 'youtube-video-id' }));
    expect(result?.outcome).toBe(outcome);
    expect(result?.providerPostId).toBe('youtube-video-id');
    const pollUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(pollUrl.searchParams.get('part')).toBe('status');
    expect(pollUrl.searchParams.get('id')).toBe('youtube-video-id');
  });

  it('keeps processing when provider returns no video/status + never assumes upload accepted = published', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));
    expect((await adapter().checkPublishStatus?.(publishInput({ providerPostId: 'video-id' })))?.outcome).toBe('PROCESSING');
    expect((await adapter().checkPublishStatus?.(publishInput()))?.outcome).toBe('PROCESSING');
    expect(fetchMock).toHaveBeenCalledTimes(1); // providerPostId missing short-circuits; no provider check
  });

  it.each([
    ['failed', 'failureReason', 'invalid_video_format'],
    ['rejected', 'rejectionReason', 'copyright_violation'],
  ])('throws permanent provider error for uploadStatus=%s', async (uploadStatus, reasonField, reason) => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [{ status: { uploadStatus, [reasonField]: reason } }] }));
    await expect(adapter().checkPublishStatus?.(publishInput({ providerPostId: 'video-id' }))).rejects.toMatchObject({
      category: 'VALIDATION',
      message: expect.stringContaining(reason),
    });
  });
});
