import { getPrisma } from '@postroom/database';
import { TokenCipher } from '@postroom/integrations';
import { PublishProcessor } from './publisher';
import { OutboxDispatcher } from './dispatcher';
import { closeQueue, getQueue, redisConnection } from './queues';

/**
 * End-to-end publishing engine test against real Postgres + Redis using the
 * explicitly labeled TEST adapter. No real social network is contacted.
 */
describe('publishing engine (integration, TEST adapter)', () => {
  const prisma = getPrisma();
  let workspaceId: string;
  let clientId: string;
  let accountId: string;

  beforeAll(async () => {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE "AuditLog","Notification","PostMetric","PublishAttempt","PostTarget","PostMedia","Post",
      "MediaAsset","OauthCredential","SocialAccount","ConnectionRequest","OauthState","Invitation",
      "ClientMember","WorkspaceMember","Session","EmailVerificationToken","PasswordResetToken",
      "Client","Workspace","User","OutboxEvent","AccountMetric" CASCADE
    `);
    await redisConnection().flushdb();

    const user = await prisma.user.create({
      data: { email: `worker-${Date.now()}@example.com`, name: 'Worker Test', passwordHash: 'not-used' },
    });
    const workspace = await prisma.workspace.create({
      data: { name: 'Worker Workspace', slug: `worker-${Date.now()}` },
    });
    await prisma.workspaceMember.create({ data: { workspaceId: workspace.id, userId: user.id, role: 'ADMIN' } });
    const client = await prisma.client.create({
      data: { workspaceId: workspace.id, name: 'Worker Client', timezone: 'Asia/Karachi', hue: 210 },
    });
    const account = await prisma.socialAccount.create({
      data: {
        workspaceId: workspace.id,
        clientId: client.id,
        provider: 'FACEBOOK',
        externalAccountId: 'fb-test-page',
        accountName: 'Test Page',
        accountType: 'PAGE',
        status: 'CONNECTED',
      },
    });
    const cipher = TokenCipher.fromEnv(process.env);
    const access = cipher.encrypt('test-access-token');
    await prisma.oauthCredential.create({
      data: {
        socialAccountId: account.id,
        provider: 'FACEBOOK',
        accessTokenEnc: access.ciphertext,
        accessTokenIv: access.iv,
        accessTokenTag: access.tag,
        keyVersion: access.keyVersion,
        scopes: ['test'],
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    workspaceId = workspace.id;
    clientId = client.id;
    accountId = account.id;
  });

  afterAll(async () => {
    await closeQueue();
    await prisma.$disconnect();
  });

  async function createPost(caption: string, destination: 'FEED' | 'STORY' = 'FEED', account = accountId) {
    const post = await prisma.post.create({
      data: {
        workspaceId,
        clientId,
        authorId: (await prisma.user.findFirstOrThrow()).id,
        type: 'PHOTO',
        caption,
        status: 'SCHEDULED',
        scheduledAt: new Date(Date.now() - 1000),
        timezone: 'Asia/Karachi',
      },
    });
    const target = await prisma.postTarget.create({
      data: {
        postId: post.id,
        socialAccountId: account,
        provider: 'FACEBOOK',
        destination,
        status: 'QUEUED',
        contentRevision: 1,
        nextAttemptAt: new Date(Date.now() - 1000),
      },
    });
    return { post, target };
  }

  it('publishes a target and never republishes a successful one', async () => {
    const { post, target } = await createPost('Hello from the test adapter');
    const processor = new PublishProcessor();
    await processor.handle({ targetId: target.id, postId: post.id, revision: 1 });

    const after = await prisma.postTarget.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.status).toBe('PUBLISHED');
    expect(after.providerPostId).toMatch(/^test-post-/);
    expect(after.attempts).toBe(1);
    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe('PUBLISHED');

    // Duplicate job delivery must be a no-op.
    await processor.handle({ targetId: target.id, postId: post.id, revision: 1 });
    const again = await prisma.postTarget.findUniqueOrThrow({ where: { id: target.id } });
    expect(again.attempts).toBe(1);
    expect(await prisma.publishAttempt.count({ where: { postTargetId: target.id } })).toBe(1);
    const attempt = await prisma.publishAttempt.findFirstOrThrow({ where: { postTargetId: target.id } });
    expect(attempt.outcome).toBe('SUCCEEDED');
  });

  it('marks ambiguous provider results for reconciliation instead of retrying blindly', async () => {
    const { post, target } = await createPost('[fail] transient provider failure');
    const processor = new PublishProcessor();
    await processor.handle({ targetId: target.id, postId: post.id, revision: 1 });

    const after = await prisma.postTarget.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.status).toBe('NEEDS_RECONCILIATION');
    expect(after.nextAttemptAt).toBeNull();
    expect(await prisma.outboxEvent.count({ where: { aggregateId: target.id } })).toBe(0);
    const attempt = await prisma.publishAttempt.findFirstOrThrow({ where: { postTargetId: target.id } });
    expect(attempt.outcome).toBe('UNKNOWN');
  });

  it('fails permanent errors without retry and notifies the team', async () => {
    const { post, target } = await createPost('[fail-permanent] invalid content');
    const processor = new PublishProcessor();
    await processor.handle({ targetId: target.id, postId: post.id, revision: 1 });

    const after = await prisma.postTarget.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.status).toBe('FAILED');
    expect(after.lastErrorCategory).toBe('VALIDATION');
    expect(await prisma.outboxEvent.count({ where: { aggregateId: target.id } })).toBe(0);
    expect(await prisma.notification.count({ where: { workspaceId } })).toBeGreaterThan(0);
  });

  it('tracks async provider processing and completes on the check job', async () => {
    const { post, target } = await createPost('[processing] needs provider processing');
    const processor = new PublishProcessor();
    await processor.handle({ targetId: target.id, postId: post.id, revision: 1 });

    const processing = await prisma.postTarget.findUniqueOrThrow({ where: { id: target.id } });
    expect(processing.status).toBe('PROCESSING');
    expect(processing.providerContainerId).toMatch(/^test-container-/);
    const checkEvent = await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: target.id, status: 'PENDING' } });
    expect((checkEvent.payload as any).mode).toBe('check');

    await processor.handle({ targetId: target.id, postId: post.id, revision: 1, mode: 'check' });
    expect((await prisma.postTarget.findUniqueOrThrow({ where: { id: target.id } })).status).toBe('PUBLISHED');
  });

  it('derives PARTIAL when one target succeeds and another fails permanently', async () => {
    const { post, target } = await createPost('partial success target');
    // A second target on the same post already exhausted its attempts.
    await prisma.postTarget.create({
      data: {
        postId: post.id,
        socialAccountId: accountId,
        provider: 'FACEBOOK',
        destination: 'STORY',
        status: 'FAILED',
        contentRevision: 1,
        lastError: 'permanent failure',
        lastErrorCategory: 'VALIDATION',
      },
    });

    const processor = new PublishProcessor();
    await processor.handle({ targetId: target.id, postId: post.id, revision: 1 });

    const updated = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(updated.status).toBe('PARTIAL');
    expect(await prisma.postTarget.count({ where: { postId: post.id, status: 'PUBLISHED' } })).toBe(1);
    expect(await prisma.postTarget.count({ where: { postId: post.id, status: 'FAILED' } })).toBe(1);
  });

  it('does not publish a cancelled post', async () => {
    const { post, target } = await createPost('cancel race');
    await prisma.$transaction([
      prisma.post.update({ where: { id: post.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } }),
      prisma.postTarget.update({ where: { id: target.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } }),
    ]);
    const processor = new PublishProcessor();
    await processor.handle({ targetId: target.id, postId: post.id, revision: 1 });
    const after = await prisma.postTarget.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.status).toBe('CANCELLED');
    expect(after.attempts).toBe(0);
    expect(await prisma.publishAttempt.count({ where: { postTargetId: target.id } })).toBe(0);
  });

  it('moves committed outbox intents into BullMQ exactly once per event id', async () => {
    const target = (await createPost('outbox dispatch')).target;
    const event = await prisma.outboxEvent.create({
      data: {
        type: 'publish.target',
        aggregateType: 'PostTarget',
        aggregateId: target.id,
        payload: { targetId: target.id, postId: target.postId, revision: 1 },
      },
    });
    const dispatcher = new OutboxDispatcher();
    await dispatcher.dispatchOnce();
    const row = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(row.status).toBe('DISPATCHED');
    const job = await getQueue().getJob(event.id);
    expect(job?.name).toBe('publish.target');
    await job?.remove();
  });
});
