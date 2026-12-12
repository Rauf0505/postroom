import { ProviderError } from '@postroom/integrations';
import { Reconciler } from './reconciler';
import { freshTokens } from './token-service';

const mockPrisma = {
  socialAccount: {
    findMany: jest.fn(),
    updateMany: jest.fn(),
  },
  notification: { create: jest.fn() },
};

jest.mock('@postroom/database', () => ({
  getPrisma: () => mockPrisma,
  Prisma: { sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }) },
}));

jest.mock('./token-service', () => ({ freshTokens: jest.fn() }));

const freshTokensMock = freshTokens as jest.Mock;

function account(status = 'CONNECTED') {
  return {
    id: 'account-youtube-1',
    workspaceId: 'workspace-1',
    clientId: 'client-1',
    provider: 'YOUTUBE',
    accountName: 'YouTube test channel',
    externalAccountId: 'channel-1',
    accountType: 'CHANNEL',
    status,
    tokenExpiresAt: new Date(Date.now() + 30_000),
    credential: { revokedAt: null },
  };
}

async function runHealth(accounts: unknown[]) {
  mockPrisma.socialAccount.findMany.mockResolvedValueOnce(accounts);
  const reconciler = new Reconciler();
  await (reconciler as any).refreshTokenHealth();
}

describe('Reconciler token health', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.socialAccount.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.notification.create.mockResolvedValue({});
  });

  it.each([30_000, 60_000, 300_000])('remains connected after %i ms when provider check/refresh succeeds', async (elapsedMs) => {
    const start = Date.now();
    const dateNow = jest.spyOn(Date, 'now').mockReturnValue(start + elapsedMs);
    try {
      const connected = account('CONNECTED');
      connected.tokenExpiresAt = new Date(start + 3600 * 1000);
      freshTokensMock.mockResolvedValueOnce({ accessToken: 'valid-or-refreshed', scopes: [] });
      await runHealth([connected]);
      expect(mockPrisma.socialAccount.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.socialAccount.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'REVOKED' } }));
    } finally {
      dateNow.mockRestore();
    }
  });

  it('refreshes/checks short-lived access-token expiry without marking a healthy account disconnected', async () => {
    freshTokensMock.mockResolvedValueOnce({ accessToken: 'fresh-access', scopes: [] });
    const connected = account('CONNECTED');
    connected.tokenExpiresAt = new Date(Date.now() - 1000);
    await runHealth([connected]);

    expect(freshTokensMock).toHaveBeenCalledWith(expect.objectContaining({ id: connected.id, provider: 'YOUTUBE' }));
    expect(mockPrisma.socialAccount.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
  });

  it.each(['EXPIRING', 'EXPIRED'])('restores %s to CONNECTED after successful provider validation/refresh', async (status) => {
    freshTokensMock.mockResolvedValueOnce({ accessToken: 'fresh-access', scopes: [] });
    await runHealth([account(status)]);
    expect(mockPrisma.socialAccount.updateMany).toHaveBeenCalledWith({ where: { id: 'account-youtube-1', status }, data: { status: 'CONNECTED' } });
    expect(mockPrisma.socialAccount.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'REVOKED' } }));
  });

  it.each([
    new ProviderError('Network error contacting Google.', 'NETWORK', true),
    new ProviderError('Timed out', 'NETWORK', true),
    new ProviderError('Rate limited', 'RATE_LIMIT', true, 429),
    new ProviderError('Provider error', 'PROVIDER_ERROR', true, 500),
    new ProviderError('Analytics permission denied', 'PERMISSION', false, 403),
    new ProviderError('Validation failed', 'VALIDATION', false, 400),
    new Error('Analytics sync failed; temporary upstream issue'),
    new Error('fetch failed'),
  ])('leaves connection + status unchanged for transient provider failure: %s', async (err) => {
    freshTokensMock.mockRejectedValueOnce(err);
    await runHealth([account('CONNECTED')]);
    expect(mockPrisma.socialAccount.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
  });

  it.each([
    new ProviderError('Google error (HTTP 401): invalid_grant', 'AUTH', false, 401),
    new ProviderError('Google error (HTTP 401): revoked', 'AUTH', false, 401),
    new Error('invalid_grant'),
    new Error('refresh token revoked'),
    new ProviderError('The access token cannot be refreshed without a valid refresh token. Reconnect the account.', 'AUTH', false),
  ])('marks EXPIRED only for genuine reauthentication requirement: %s', async (err) => {
    freshTokensMock.mockRejectedValueOnce(err);
    await runHealth([account('CONNECTED')]);
    expect(mockPrisma.socialAccount.updateMany).toHaveBeenCalledWith({ where: { id: 'account-youtube-1', status: 'CONNECTED' }, data: { status: 'EXPIRED' } });
    expect(mockPrisma.socialAccount.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'REVOKED' } }));
  });

  it('processes multiple independent channels + accounts; one failure does not affect another', async () => {
    const first = account('CONNECTED');
    first.id = 'youtube-account-1';
    first.externalAccountId = 'channel-1';
    const second = account('CONNECTED');
    second.id = 'youtube-account-2';
    second.externalAccountId = 'channel-2';
    second.clientId = 'client-2';
    second.workspaceId = 'workspace-2';
    freshTokensMock.mockRejectedValueOnce(new ProviderError('Temporary', 'RATE_LIMIT', true, 429)).mockResolvedValueOnce({ accessToken: 'fresh-2', scopes: [] });
    await runHealth([first, second]);
    expect(freshTokensMock).toHaveBeenCalledTimes(2);
    expect(freshTokensMock.mock.calls.map((call) => call[0].id)).toEqual(['youtube-account-1', 'youtube-account-2']);
    expect(mockPrisma.socialAccount.updateMany).not.toHaveBeenCalled(); // first rate-limited; second connected + healthy
  });

  it('only scans connected/expiring/expired non-revoked accounts; explicit REVOKED/disconnected is excluded', async () => {
    freshTokensMock.mockResolvedValueOnce({ accessToken: 'fresh-access', scopes: [] });
    await runHealth([account('CONNECTED')]);
    expect(mockPrisma.socialAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { in: ['CONNECTED', 'EXPIRING', 'EXPIRED'] }, credential: { revokedAt: null } }) }),
    );
  });
});
