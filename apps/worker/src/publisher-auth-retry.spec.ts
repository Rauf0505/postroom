import { ProviderError } from '@postroom/integrations';
import { PublishProcessor } from './publisher';
import { freshTokens } from './token-service';

const mockPrisma = {
  postTarget: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
  publishAttempt: { create: jest.fn(), updateMany: jest.fn() },
  socialAccount: { update: jest.fn() },
  oauthCredential: { updateMany: jest.fn() },
  outboxEvent: { create: jest.fn() },
  notification: { create: jest.fn() },
  post: { findUnique: jest.fn(), update: jest.fn() },
  $executeRaw: jest.fn(),
  $transaction: jest.fn(),
};

jest.mock('@postroom/database', () => ({ Prisma: { InputJsonValue: Object, sql: jest.fn() }, getPrisma: () => mockPrisma }));
jest.mock('./token-service', () => ({ freshTokens: jest.fn() }));
jest.mock('./logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock('./storage', () => ({ mediaUrl: jest.fn(async (id: string) => `https://signed.example/${id}`) }));
jest.mock('./env', () => ({ env: () => ({ WORKER_ID: 'test-worker' }) }));

let adapter: {
  provider: 'YOUTUBE';
  isConfigured: () => boolean;
  refresh?: () => Promise<unknown>;
  checkPublishStatus: jest.Mock;
  publish: jest.Mock;
};

jest.mock('@postroom/integrations', () => ({
  ...jest.requireActual('@postroom/integrations'),
  createAdapter: jest.fn(() => adapter),
}));

const freshTokensMock = freshTokens as jest.Mock;

function target() {
  return {
    id: 'target-1',
    postId: 'post-1',
    contentRevision: 1,
    status: 'PROCESSING',
    providerPostId: 'youtube-video-id',
    providerContainerId: null,
    providerUploadId: null,
    attempts: 0,
    maxAttempts: 3,
    lastError: null,
    lastErrorCategory: null,
    destination: 'FEED',
    provider: 'YOUTUBE',
    socialAccountId: 'account-1',
    socialAccount: {
      id: 'account-1',
      externalAccountId: 'channel-1',
      accountType: 'CHANNEL',
      accountName: 'Channel',
      credential: null,
    },
    post: {
      id: 'post-1',
      workspaceId: 'workspace-1',
      scheduledAt: new Date(Date.now() - 1000),
      caption: 'Caption',
      type: 'VIDEO',
      providerSettings: {},
      media: [],
      status: 'SCHEDULED',
      publishedAt: null,
    },
  };
}

async function runCheck() {
  const processor = new PublishProcessor();
  await processor.handle({ targetId: 'target-1', postId: 'post-1', revision: 1, mode: 'check' });
}

describe('Publisher provider HTTP 401 recovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const fresh = target();
    mockPrisma.postTarget.findUnique.mockResolvedValue(fresh);
    mockPrisma.postTarget.findUniqueOrThrow.mockResolvedValue(fresh);
    mockPrisma.$executeRaw.mockResolvedValue(1);
    mockPrisma.$transaction.mockImplementation(async (operations: unknown[]) => operations);
    mockPrisma.postTarget.update.mockResolvedValue({});
    mockPrisma.publishAttempt.create.mockResolvedValue({});
    mockPrisma.publishAttempt.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.outboxEvent.create.mockResolvedValue({});
    mockPrisma.notification.create.mockResolvedValue({});
    mockPrisma.post.findUnique.mockResolvedValue({ ...fresh.post, targets: [], id: 'post-1' });
    mockPrisma.post.update.mockResolvedValue({});
    freshTokensMock.mockResolvedValue({ accessToken: 'old-access-token', refreshToken: 'refresh-token', scopes: [] });
    adapter = {
      provider: 'YOUTUBE',
      isConfigured: () => true,
      refresh: jest.fn(),
      checkPublishStatus: jest.fn(),
      publish: jest.fn(),
    };
  });

  it('refreshes once + retries original provider check once after ProviderError AUTH / HTTP 401', async () => {
    const authFailure = new ProviderError('Google error (HTTP 401): invalid credentials', 'AUTH', false, 401);
    adapter.checkPublishStatus.mockRejectedValueOnce(authFailure).mockResolvedValueOnce({ outcome: 'PROCESSING', providerPostId: 'youtube-video-id' });
    freshTokensMock
      .mockResolvedValueOnce({ accessToken: 'old-access-token', refreshToken: 'refresh-token', scopes: [] })
      .mockResolvedValueOnce({ accessToken: 'new-access-token', refreshToken: 'refresh-token', scopes: [] });

    await runCheck();

    expect(adapter.checkPublishStatus).toHaveBeenCalledTimes(2);
    expect(adapter.checkPublishStatus.mock.calls[0][0].accessToken).toBe('old-access-token');
    expect(adapter.checkPublishStatus.mock.calls[1][0].accessToken).toBe('new-access-token');
    expect(adapter.checkPublishStatus.mock.calls[0][0].providerPostId).toBe('youtube-video-id');
    expect(adapter.checkPublishStatus.mock.calls[1][0].providerPostId).toBe('youtube-video-id');
    expect(freshTokensMock).toHaveBeenCalledTimes(2);
    expect(freshTokensMock.mock.calls[1][1]).toEqual({ forceRefresh: true });
  });

  it.each([
    new ProviderError('Rate limited', 'RATE_LIMIT', true, 429),
    new ProviderError('Permission denied', 'PERMISSION', false, 403),
    new ProviderError('Invalid request', 'VALIDATION', false, 400),
    new ProviderError('Provider error', 'PROVIDER_ERROR', true, 500),
    new ProviderError('Ambiguous result', 'UNKNOWN', false),
    new ProviderError('Network error', 'NETWORK', true),
  ])('does not retry non-401 provider failure %s', async (err) => {
    adapter.checkPublishStatus.mockRejectedValueOnce(err);
    await expect(runCheck()).resolves.toBeUndefined(); // Publisher.finishFailure handles classification
    expect(adapter.checkPublishStatus).toHaveBeenCalledTimes(1);
    expect(freshTokensMock).toHaveBeenCalledTimes(1);
  });

  it('does not force refresh if refresh capability/token absent', async () => {
    adapter.refresh = undefined;
    adapter.checkPublishStatus.mockRejectedValueOnce(new ProviderError('Unauthorized', 'AUTH', false, 401));
    await runCheck();
    expect(adapter.checkPublishStatus).toHaveBeenCalledTimes(1);
    expect(freshTokensMock).toHaveBeenCalledTimes(1);
  });
});
