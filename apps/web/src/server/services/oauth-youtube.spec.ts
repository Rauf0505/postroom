import { OauthService } from './oauth';

jest.mock('../prisma', () => ({ prisma: {} }));
const mockPrisma = jest.requireMock('../prisma').prisma;
Object.assign(mockPrisma, {
  client: { findFirst: jest.fn() },
  socialAccount: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    count: jest.fn(),
    upsert: jest.fn(),
    update: jest.fn(),
  },
  oauthCredential: { upsert: jest.fn(), deleteMany: jest.fn() },
  $transaction: jest.fn(),
});
jest.mock('../audit', () => ({ audit: { record: jest.fn(async () => {}) } }));
jest.mock('@postroom/integrations', () => ({
  ...jest.requireActual('@postroom/integrations'),
  createAdapter: jest.fn(() => ({ isConfigured: () => true, validate: jest.fn(async () => ({ ok: true, accountName: 'Channel' })) })),
}));

function encrypted(value: string) {
  return { ciphertext: `encrypted:${value}`, iv: `iv:${value}`, tag: `tag:${value}`, keyVersion: 1 };
}

jest.mock('../crypto', () => ({
  crypto: {
    encrypt: jest.fn((value: string) => encrypted(value)),
    decrypt: jest.fn((value: { ciphertext: string }) => value.ciphertext.replace(/^encrypted:/, '')),
    hashToken: jest.fn(),
    randomToken: jest.fn(),
    pkceVerifier: jest.fn(),
    currentKeyVersion: 1,
  },
}));

const scope = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'];

function tokenPayload(refreshToken?: string) {
  return JSON.stringify({ accessToken: 'new-access-token', refreshToken, expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(), scopes: scope });
}

function selectionContext() {
  return {
    workspaceId: 'workspace-1',
    clientId: 'client-1',
    provider: 'YOUTUBE',
    initiatorUserId: 'user-1',
    tokens: encrypted(tokenPayload()),
    accounts: [{ externalAccountId: 'channel-1', name: 'Channel', type: 'CHANNEL' }],
    createdAt: new Date().toISOString(),
  };
}

async function complete(externalIds = ['channel-1'], context = selectionContext()) {
  return (new OauthService() as any).completeSelection(context, externalIds, 'user-1');
}

describe('YouTube OAuth credential preservation + channel scoping', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.client.findFirst.mockResolvedValue({ id: 'client-1', workspaceId: 'workspace-1' });
    mockPrisma.socialAccount.findUnique.mockResolvedValue(null);
    mockPrisma.socialAccount.count.mockResolvedValue(0);
    mockPrisma.socialAccount.upsert.mockImplementation(async ({ where }: any) => ({
      id: `account-${where.clientId_provider_externalAccountId.externalAccountId}`,
      provider: 'YOUTUBE',
      accountName: 'Channel',
      accountType: 'CHANNEL',
    }));
    mockPrisma.oauthCredential.upsert.mockResolvedValue({});
    mockPrisma.socialAccount.update.mockResolvedValue({});
    mockPrisma.oauthCredential.deleteMany.mockResolvedValue({ count: 1 });
    mockPrisma.$transaction.mockImplementation(async (operations: unknown[]) => operations);
  });

  it('preserves + re-encrypts existing refresh token when provider omits refresh_token on reconnect', async () => {
    const oldRefresh = encrypted('original-refresh-token');
    mockPrisma.socialAccount.findUnique.mockResolvedValueOnce({
      id: 'account-channel-1',
      status: 'CONNECTED',
      credential: {
        refreshTokenEnc: oldRefresh.ciphertext,
        refreshTokenIv: oldRefresh.iv,
        refreshTokenTag: oldRefresh.tag,
        keyVersion: 1,
        revokedAt: null,
      },
    });
    const context = selectionContext(); // tokenPayload(refreshToken=undefined)
    await complete(['channel-1'], context);

    const update = mockPrisma.oauthCredential.upsert.mock.calls[0][0].update;
    expect(update.refreshTokenEnc).toBe(encrypted('original-refresh-token').ciphertext);
    expect(update.refreshTokenIv).toBe(encrypted('original-refresh-token').iv);
    expect(update.refreshTokenTag).toBe(encrypted('original-refresh-token').tag);
    expect(update.refreshTokenEnc).not.toBeNull();
    expect(update.revokedAt).toBeNull();
  });

  it('uses replacement refresh token when Google returns one', async () => {
    const context = selectionContext();
    context.tokens = encrypted(tokenPayload('replacement-refresh-token'));
    await complete(['channel-1'], context);
    const update = mockPrisma.oauthCredential.upsert.mock.calls[0][0].update;
    expect(update.refreshTokenEnc).toBe(encrypted('replacement-refresh-token').ciphertext);
    expect(update.refreshTokenIv).toBe(encrypted('replacement-refresh-token').iv);
    expect(update.refreshTokenTag).toBe(encrypted('replacement-refresh-token').tag);
  });

  it('allows multiple eligible YouTube channels per client + workspace; connecting another does not overwrite', async () => {
    const context = selectionContext();
    context.accounts.push({ externalAccountId: 'channel-2', name: 'Channel 2', type: 'CHANNEL' });
    mockPrisma.socialAccount.findUnique.mockResolvedValue(null); // neither external channel already exists
    mockPrisma.socialAccount.count.mockResolvedValue(99); // ignored for YouTube
    mockPrisma.socialAccount.upsert.mockImplementation(async ({ where }: any) => ({
      id: `account-${where.clientId_provider_externalAccountId.externalAccountId}`,
      provider: 'YOUTUBE',
      accountName: 'Channel',
      accountType: 'CHANNEL',
    }));
    mockPrisma.oauthCredential.upsert.mockResolvedValue({});

    await complete(['channel-1', 'channel-2'], context);

    expect(mockPrisma.oauthCredential.upsert).toHaveBeenCalledTimes(2);
    expect(mockPrisma.socialAccount.count).not.toHaveBeenCalled();
    expect(mockPrisma.oauthCredential.upsert.mock.calls.map((call: any[]) => call[0].where)).toEqual([
      { socialAccountId: 'account-channel-1' },
      { socialAccountId: 'account-channel-2' },
    ]);
    expect(mockPrisma.socialAccount.upsert.mock.calls.map((call: any[]) => call[0].where.clientId_provider_externalAccountId.externalAccountId)).toEqual(['channel-1', 'channel-2']);
  });

  it('creates separate credentials per channel; keying includes client + provider + external channel id', async () => {
    const context = selectionContext();
    context.accounts.push({ externalAccountId: 'channel-2', name: 'Channel 2', type: 'CHANNEL' });
    // Current product restricts one active provider per client; use separate
    // clients to test independent credentials + tenant/client scoping.
    await complete(['channel-1'], context);
    expect(mockPrisma.socialAccount.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { clientId_provider_externalAccountId: { clientId: 'client-1', provider: 'YOUTUBE', externalAccountId: 'channel-1' } },
      include: { credential: true },
    }));
    expect(mockPrisma.oauthCredential.upsert.mock.calls[0][0].where).toEqual({ socialAccountId: 'account-channel-1' });

    jest.clearAllMocks();
    const otherClient = { ...selectionContext(), clientId: 'client-2', accounts: [{ externalAccountId: 'channel-2', name: 'Channel 2', type: 'CHANNEL' }] };
    mockPrisma.client.findFirst.mockResolvedValue({ id: 'client-2', workspaceId: 'workspace-1' });
    mockPrisma.socialAccount.findUnique.mockResolvedValue(null);
    mockPrisma.socialAccount.count.mockResolvedValue(0);
    mockPrisma.socialAccount.upsert.mockResolvedValue({ id: 'account-channel-2', provider: 'YOUTUBE', accountName: 'Channel 2', accountType: 'CHANNEL' });
    mockPrisma.oauthCredential.upsert.mockResolvedValue({});
    await complete(['channel-2'], otherClient);
    expect(mockPrisma.socialAccount.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { clientId_provider_externalAccountId: { clientId: 'client-2', provider: 'YOUTUBE', externalAccountId: 'channel-2' } },
    }));
  });

  it.each(['FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'LINKEDIN'])('%s retains original one-active-account-per-provider/client restriction', async (provider) => {
    const context = { ...selectionContext(), provider, accounts: [{ externalAccountId: 'external-1', name: 'One', type: 'PAGE' }] };
    mockPrisma.socialAccount.findUnique.mockResolvedValue(null);
    mockPrisma.socialAccount.count.mockResolvedValue(1);
    await expect(complete(['external-1'], context)).rejects.toMatchObject({ status: 409, name: 'ApiError' });
    expect(mockPrisma.oauthCredential.upsert).not.toHaveBeenCalled();
  });

  it('disconnect removes only selected account credential + marks only selected channel revoked', async () => {
    mockPrisma.socialAccount.findFirst.mockResolvedValueOnce({
      id: 'channel-account-1',
      workspaceId: 'workspace-1',
      clientId: 'client-1',
      provider: 'YOUTUBE',
      accountName: 'One',
      credential: null,
    });
    // No provider adapter revocation call needed for this persistence check.
    const auth = { workspace: { id: 'workspace-1' }, user: { id: 'user-1' }, membership: { role: 'ADMIN' }, clientIds: [] };
    await (new OauthService() as any).disconnect(auth, 'channel-account-1');

    expect(mockPrisma.oauthCredential.deleteMany).toHaveBeenCalledWith({ where: { socialAccountId: 'channel-account-1' } });
    expect(mockPrisma.socialAccount.update).toHaveBeenCalledWith({ where: { id: 'channel-account-1' }, data: { status: 'REVOKED', tokenExpiresAt: null } });
    expect(mockPrisma.oauthCredential.deleteMany).not.toHaveBeenCalledWith({ where: { provider: 'YOUTUBE' } });
    expect(mockPrisma.socialAccount.update).not.toHaveBeenCalledWith(expect.objectContaining({ where: { provider: 'YOUTUBE' } }));
  });
});
