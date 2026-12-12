import { ProviderError } from '@postroom/integrations';
import { freshTokens } from './token-service';
import { encryptTokens } from './tokens';
import { createAdapter } from '@postroom/integrations';

const mockPrisma = {
  $executeRaw: jest.fn(),
  $transaction: jest.fn(),
  oauthCredential: { update: jest.fn() },
  socialAccount: { update: jest.fn() },
};

jest.mock('@postroom/database', () => ({ getPrisma: () => mockPrisma }));
jest.mock('@postroom/integrations', () => ({
  ...jest.requireActual('@postroom/integrations'),
  createAdapter: jest.fn(),
}));

const createAdapterMock = createAdapter as jest.Mock;

function makeAccount(overrides: { expiresAt?: Date | null; includeRefresh?: boolean; status?: string } = {}) {
  const enc = encryptTokens({ accessToken: 'old-access-token', refreshToken: overrides.includeRefresh === false ? undefined : 'old-refresh-token' });
  const credential = {
    id: 'credential-1',
    socialAccountId: 'account-youtube-1',
    provider: 'YOUTUBE',
    ...enc,
    tokenType: 'Bearer',
    scopes: ['https://www.googleapis.com/auth/youtube.upload'],
    expiresAt: overrides.expiresAt === undefined ? new Date(Date.now() + 60 * 60 * 1000) : overrides.expiresAt,
    lastRefreshedAt: new Date(),
    refreshLockedUntil: null,
    revokedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    keyVersion: enc.keyVersion,
  };
  const account = {
    id: 'account-youtube-1',
    workspaceId: 'workspace-1',
    clientId: 'client-1',
    provider: 'YOUTUBE',
    externalAccountId: 'channel-1',
    accountName: 'Channel',
    accountType: 'CHANNEL',
    avatarUrl: null,
    status: 'CONNECTED',
    connectedById: null,
    lastVerifiedAt: new Date(),
    tokenExpiresAt: credential.expiresAt,
    createdAt: new Date(),
    updatedAt: new Date(),
    credential,
  };
  return account;
}

describe('freshTokens persistence + refresh', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$executeRaw.mockResolvedValue(1);
    mockPrisma.$transaction.mockImplementation(async (operations: unknown[]) => operations);
    mockPrisma.oauthCredential.update.mockImplementation((args) => args);
    mockPrisma.socialAccount.update.mockImplementation((args) => args);
  });

  it('returns persisted tokens when access token is not expiring; does not contact provider', async () => {
    const tokens = await freshTokens(makeAccount() as any);
    expect(tokens.accessToken).toBe('old-access-token');
    expect(tokens.refreshToken).toBe('old-refresh-token');
    expect(createAdapterMock).not.toHaveBeenCalled();
  });

  it('refreshes expired access token; persists access + preserved refresh + correct expires_at atomically when provider omits refresh_token', async () => {
    const expiresAt = new Date(Date.now() + 3600 * 1000);
    const refresh = jest.fn(async () => ({ accessToken: 'new-access-token', scopes: [], expiresAt }));
    createAdapterMock.mockReturnValueOnce({ refresh });
    const account = makeAccount({ expiresAt: new Date(Date.now() - 1000) });
    const originalEncrypted = { ...(account.credential as any) };

    const result = await freshTokens(account as any);

    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'old-access-token', refreshToken: 'old-refresh-token' }));
    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockPrisma.oauthCredential.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.socialAccount.update).toHaveBeenCalledTimes(1);

    const credentialUpdate = mockPrisma.oauthCredential.update.mock.calls[0][0];
    expect(credentialUpdate.where).toEqual({ socialAccountId: account.id });
    expect(credentialUpdate.data.accessTokenEnc).toEqual(expect.any(String));
    expect(credentialUpdate.data.refreshTokenEnc).toEqual(expect.any(String));
    expect(credentialUpdate.data.refreshTokenIv).toEqual(expect.any(String));
    expect(credentialUpdate.data.refreshTokenTag).toEqual(expect.any(String));
    expect(credentialUpdate.data.refreshTokenEnc).not.toBe(originalEncrypted.refreshTokenEnc);
    expect(credentialUpdate.data.refreshTokenEnc).not.toBeNull();
    expect(credentialUpdate.data.expiresAt).toEqual(expiresAt);
    expect(credentialUpdate.data.refreshLockedUntil).toBeNull();
    expect(credentialUpdate.data.keyVersion).toBe(1);
    expect(mockPrisma.socialAccount.update).toHaveBeenCalledWith({
      where: { id: account.id },
      data: { tokenExpiresAt: expiresAt, status: 'CONNECTED' },
    });
    expect(result.accessToken).toBe('new-access-token');
    expect(result.refreshToken).toBe('old-refresh-token');
  });

  it('uses replacement refresh token returned by provider', async () => {
    const expiresAt = new Date(Date.now() + 3600 * 1000);
    createAdapterMock.mockReturnValueOnce({ refresh: jest.fn(async () => ({ accessToken: 'new-access', refreshToken: 'new-refresh', scopes: [], expiresAt })) });
    await freshTokens(makeAccount({ expiresAt: new Date(Date.now() - 1000) }) as any);
    const update = mockPrisma.oauthCredential.update.mock.calls[0][0];
    expect(update.data.refreshTokenEnc).toEqual(expect.any(String));
    expect(update.data.refreshTokenEnc).not.toBeNull();
  });

  it('forces provider refresh for provider HTTP 401 recovery even when local expires_at is in future', async () => {
    const expiresAt = new Date(Date.now() + 3600 * 1000);
    const refresh = jest.fn(async () => ({ accessToken: 'recovered-access', scopes: [], expiresAt }));
    createAdapterMock.mockReturnValueOnce({ refresh });
    await freshTokens(makeAccount() as any, { forceRefresh: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('prevents concurrent refresh races + does not clear another worker lock', async () => {
    mockPrisma.$executeRaw.mockResolvedValueOnce(0);
    const refresh = jest.fn();
    createAdapterMock.mockReturnValueOnce({ refresh });
    let caught: any;
    try {
      await freshTokens(makeAccount({ expiresAt: new Date(Date.now() - 1000) }) as any);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect(caught.category).toBe('RATE_LIMIT');
    expect(caught.retryable).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1); // no reset UPDATE
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    new ProviderError('Network error contacting Google.', 'NETWORK', true),
    new ProviderError('Rate limited', 'RATE_LIMIT', true, 429),
    new ProviderError('Provider error', 'PROVIDER_ERROR', true, 500),
    new ProviderError('Permission denied', 'PERMISSION', false, 403),
    new Error('temporary upstream issue'),
  ])('temporary refresh failure preserves credentials + refresh token + status; releases lock only', async (err) => {
    createAdapterMock.mockReturnValueOnce({ refresh: jest.fn(async () => { throw err; }) });
    await expect(freshTokens(makeAccount({ expiresAt: new Date(Date.now() - 1000) }) as any)).rejects.toBe(err);

    // Lock acquisition + lock release, no access/refresh rewrites.
    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(mockPrisma.oauthCredential.update).toHaveBeenCalledTimes(1); // lock release constructed + called
    const lockRelease = mockPrisma.oauthCredential.update.mock.calls[0][0];
    expect(lockRelease.data).toEqual({ refreshLockedUntil: null });
    expect(lockRelease.data.revokedAt).toBeUndefined();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('marks revokedAt + EXPIRED only for invalid_grant / revoked / invalid_client / AUTH', async () => {
    const err = new ProviderError('Google error (HTTP 400): invalid_grant', 'PROVIDER_ERROR', false, 400);
    createAdapterMock.mockReturnValueOnce({ refresh: jest.fn(async () => { throw err; }) });
    await expect(freshTokens(makeAccount({ expiresAt: new Date(Date.now() - 1000) }) as any)).rejects.toBe(err);
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1); // revokedAt + status
  });

  it('does not refresh/mark revoked when no refresh token + access token not expired', async () => {
    await expect(freshTokens(makeAccount({ includeRefresh: false }) as any)).resolves.toMatchObject({ accessToken: 'old-access-token' });
    expect(createAdapterMock).not.toHaveBeenCalled();
  });

  it('requires reconnect when expired + no refresh token', async () => {
    createAdapterMock.mockReturnValueOnce({}); // adapter exists; refresh capability/token absent
    let caught: any;
    try {
      await freshTokens(makeAccount({ expiresAt: new Date(Date.now() - 1000), includeRefresh: false }) as any);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderError);
    expect(caught.category).toBe('AUTH');
    expect(caught.message).toMatch(/Reconnect/);
  });
});
