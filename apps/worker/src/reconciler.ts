import { Prisma, getPrisma } from '@postroom/database';
import { ProviderError } from '@postroom/integrations';
import { env } from './env';
import { logger } from './logger';
import { freshTokens } from './token-service';

function reauthorizationRequired(err: unknown): boolean {
  if (err instanceof ProviderError && err.category === 'AUTH') return true;
  const message = err instanceof Error ? err.message : String(err);
  return /invalid_grant|unauthorized_client|invalid_client|revoked|reconnect|cannot be refreshed/i.test(message);
}

/**
 * Repairs state that can drift during crashes/outages:
 * - expired publishing leases become NEEDS_RECONCILIATION (never blindly retried)
 * - async provider processing is polled
 * - due targets with no outbox intent are re-enqueued
 * - token health is refreshed
 */
export class Reconciler {
  private readonly prisma = getPrisma();
  private running = false;
  private timer: NodeJS.Timeout | null = null;

  start(): void {
    this.running = true;
    void this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (!this.running) return;
    this.timer = setTimeout(() => void this.tick(), env().RECONCILER_INTERVAL_MS);
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    try {
      await this.recoverExpiredLeases();
      await this.pollProcessing();
      await this.recoverMissedJobs();
      await this.refreshTokenHealth();
      await this.cleanup();
    } catch (err) {
      logger.error({ err: (err as Error).message }, 'reconciler tick failed');
    } finally {
      this.schedule();
    }
  }

  private async recoverExpiredLeases(): Promise<void> {
    const stuck = await this.prisma.$queryRaw<Array<{ id: string; post_id: string }>>(Prisma.sql`
      SELECT id, "postId" AS post_id
      FROM "PostTarget"
      WHERE status = 'UPLOADING' AND "leaseExpiresAt" IS NOT NULL AND "leaseExpiresAt" < now()
      LIMIT 50
    `);
    for (const row of stuck) {
      const updated = await this.prisma.postTarget.updateMany({
        where: { id: row.id, status: 'UPLOADING', leaseExpiresAt: { lt: new Date() } },
        data: {
          status: 'NEEDS_RECONCILIATION',
          leaseOwner: null,
          leaseExpiresAt: null,
          nextAttemptAt: null,
          lastError: 'The worker stopped while publishing. The remote result is unknown; check the platform before retrying.',
        },
      });
      if (updated.count) {
        await this.prisma.publishAttempt.updateMany({
          where: { postTargetId: row.id, outcome: 'STARTED' },
          data: { outcome: 'UNKNOWN', finishedAt: new Date() },
        });
        const post = await this.prisma.post.findUnique({ where: { id: row.post_id } });
        if (post) {
          await this.prisma.notification.create({
            data: {
              workspaceId: post.workspaceId,
              type: 'PUBLISH_FAILED',
              title: 'Publishing result unknown',
              body: 'A worker stopped mid-publish. Check the social platform before retrying so the post is not duplicated.',
            },
          });
        }
      }
    }
  }

  private async pollProcessing(): Promise<void> {
    const due = await this.prisma.postTarget.findMany({
      where: {
        status: 'PROCESSING',
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }],
        AND: [{ OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: new Date() } }] }],
      },
      take: 50,
    });
    for (const target of due) {
      const claimed = await this.prisma.postTarget.updateMany({
        where: { id: target.id, status: 'PROCESSING', nextAttemptAt: { lte: new Date() } },
        data: { nextAttemptAt: new Date(Date.now() + 5 * 60 * 1000) },
      });
      if (claimed.count === 1) {
        await this.prisma.outboxEvent.create({
          data: {
            type: 'publish.target',
            aggregateType: 'PostTarget',
            aggregateId: target.id,
            payload: { targetId: target.id, postId: target.postId, revision: target.contentRevision, mode: 'check' } as Prisma.InputJsonValue,
            availableAt: new Date(),
          },
        });
      }
    }
  }

  private async recoverMissedJobs(): Promise<void> {
    const due = await this.prisma.$queryRaw<Array<{ id: string; post_id: string; content_revision: number }>>(Prisma.sql`
      SELECT t.id, t."postId" AS post_id, t."contentRevision" AS content_revision
      FROM "PostTarget" t
      JOIN "Post" p ON p.id = t."postId"
      WHERE t.status = 'QUEUED'
        AND p."scheduledAt" IS NOT NULL AND p."scheduledAt" <= now()
        AND (t."nextAttemptAt" IS NULL OR t."nextAttemptAt" <= now())
        AND t."updatedAt" < now() - interval '2 minutes'
      LIMIT 50
    `);
    for (const row of due) {
      const pending = await this.prisma.outboxEvent.findFirst({ where: { aggregateId: row.id, status: 'PENDING' } });
      if (pending) continue;
      await this.prisma.outboxEvent.create({
        data: {
          type: 'publish.target',
          aggregateType: 'PostTarget',
          aggregateId: row.id,
          payload: { targetId: row.id, postId: row.post_id, revision: row.content_revision } as Prisma.InputJsonValue,
          availableAt: new Date(),
        },
      });
    }
  }

  private async refreshTokenHealth(): Promise<void> {
    const accounts = await this.prisma.socialAccount.findMany({
      where: {
        status: { in: ['CONNECTED', 'EXPIRING', 'EXPIRED'] },
        credential: { revokedAt: null },
      },
      include: { credential: true },
      take: 500,
    });
    for (const account of accounts) {
      if (!account.credential) continue;
      const previousStatus = account.status;
      try {
        // freshTokens checks the real stored expiresAt, refreshes within its
        // safety window under a DB lock, preserves refresh tokens, and persists
        // rotated credentials atomically. Access-token expiry alone must not
        // mark a YouTube (or any other provider) login disconnected.
        await freshTokens(account);
        if (previousStatus !== 'CONNECTED') {
          await this.prisma.socialAccount.updateMany({
            where: { id: account.id, status: previousStatus },
            data: { status: 'CONNECTED' },
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const safeMessage = message.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[redacted]').slice(0, 500);
        logger.warn({ accountId: account.id, provider: account.provider, err: safeMessage }, 'token health check failed; connection state preserved');

        // Transient network, timeout, rate-limit, analytics, permission and
        // provider errors do not revoke a login. Only genuine reauthentication
        // requirements move CONNECTED/EXPIRING -> EXPIRED. freshTokens itself
        // records invalid_grant/revoked token revocation. Explicit REVOKED is
        // only set by disconnect and is never queried or overwritten here.
        if (!reauthorizationRequired(err)) continue;
        if (previousStatus === 'EXPIRED') continue;
        const updated = await this.prisma.socialAccount.updateMany({
          where: { id: account.id, status: previousStatus },
          data: { status: 'EXPIRED' },
        });
        if (updated.count) {
          await this.prisma.notification.create({
            data: {
              workspaceId: account.workspaceId,
              type: 'TOKEN_EXPIRED',
              title: `${account.provider} login expired`,
              body: `${account.accountName} must be reconnected in Postroom.`.slice(0, 500),
            },
          });
        }
      }
    }
  }

  private async cleanup(): Promise<void> {
    const now = new Date();
    await this.prisma.outboxEvent.deleteMany({
      where: {
        OR: [
          { status: 'DISPATCHED', dispatchedAt: { lt: new Date(now.getTime() - 30 * 24 * 3600 * 1000) } },
          { status: 'FAILED', createdAt: { lt: new Date(now.getTime() - 90 * 24 * 3600 * 1000) } },
        ],
      },
    });
    await this.prisma.oauthState.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 24 * 3600 * 1000) } } });
  }
}
