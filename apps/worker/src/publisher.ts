import { Prisma, getPrisma } from '@postroom/database';
import { createAdapter, ProviderError, PublishInput, PublishResult } from '@postroom/integrations';
import { derivePostStatus } from '@postroom/shared';
import { logger } from './logger';
import { freshTokens } from './token-service';
import { mediaUrl } from './storage';
import { env } from './env';
import { classifyFailure, FailureCategory } from './retry-policy';

export interface PublishJobData {
  targetId: string;
  postId: string;
  revision: number;
  mode?: 'publish' | 'check';
}

const LEASE_MINUTES = 10;

/**
 * Executes one post target.
 *
 * Exactly-once remote publishing is impossible without provider idempotency,
 * so this uses: atomic lease claiming (duplicate jobs cannot both publish),
 * revision checks (stale edits never publish), terminal-state checks (success
 * is never retried), and NEEDS_RECONCILIATION for ambiguous results.
 */
export class PublishProcessor {
  private readonly prisma = getPrisma();
  private readonly workerId = env().WORKER_ID ?? `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

  async handle(data: PublishJobData): Promise<void> {
    const target = await this.prisma.postTarget.findUnique({
      where: { id: data.targetId },
      include: {
        post: { include: { media: { include: { mediaAsset: true }, orderBy: { position: 'asc' } } } },
        socialAccount: { include: { credential: true } },
      },
    });
    if (!target) return;
    if (target.status === 'PUBLISHED' || target.status === 'CANCELLED') return;
    if (target.post.status === 'CANCELLED') return;
    if (target.contentRevision !== data.revision && target.status !== 'PROCESSING') return;

    const now = Date.now();
    if (target.post.scheduledAt && target.post.scheduledAt.getTime() > now + 2000) {
      await this.requeueLater(target.id, target.postId, target.contentRevision, target.post.scheduledAt);
      return;
    }

    const mode: 'publish' | 'check' = data.mode ?? (target.status === 'PROCESSING' ? 'check' : 'publish');

    if (mode === 'publish') {
      const claimed = await this.prisma.$executeRaw`
        UPDATE "PostTarget"
        SET status = 'UPLOADING', "leaseOwner" = ${this.workerId},
            "leaseExpiresAt" = now() + interval '10 minutes', "updatedAt" = now()
        WHERE id = ${target.id}::uuid AND status = 'QUEUED'
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < now())
      `;
      if (claimed !== 1) {
        logger.info({ targetId: target.id }, 'target already claimed or not queued');
        return;
      }
    } else {
      const claimed = await this.prisma.$executeRaw`
        UPDATE "PostTarget"
        SET "leaseOwner" = ${this.workerId},
            "leaseExpiresAt" = now() + interval '10 minutes', "updatedAt" = now()
        WHERE id = ${target.id}::uuid AND status = 'PROCESSING'
          AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < now())
      `;
      if (claimed !== 1) return;
    }

    const fresh = await this.prisma.postTarget.findUniqueOrThrow({
      where: { id: target.id },
      include: {
        post: { include: { media: { include: { mediaAsset: true }, orderBy: { position: 'asc' } } } },
        socialAccount: { include: { credential: true } },
      },
    });
    // Cancellation may have happened between load and claim.
    if (fresh.status === 'CANCELLED' || fresh.post.status === 'CANCELLED') {
      await this.releaseLease(fresh.id);
      return;
    }

    const attemptNumber = fresh.attempts + 1;
    await this.prisma.$transaction([
      this.prisma.postTarget.update({
        where: { id: fresh.id },
        data: { attempts: { increment: 1 } },
      }),
      this.prisma.publishAttempt.create({
        data: { postTargetId: fresh.id, attemptNumber, outcome: 'STARTED' },
      }),
    ]);

    const startedAt = Date.now();
    let tokens;
    try {
      tokens = await freshTokens(fresh.socialAccount);
    } catch (err) {
      await this.finishFailure(fresh, attemptNumber, err, startedAt);
      return;
    }

    try {
      const adapter = createAdapter(fresh.provider as any, process.env);
      if (!adapter.isConfigured()) {
        throw new ProviderError(`${fresh.provider} is not configured on this server.`, 'VALIDATION', false);
      }

      const media = [];
      for (const m of fresh.post.media) {
        media.push({
          url: await mediaUrl(m.mediaAsset.storageKey),
          mimeType: m.mediaAsset.mimeType,
          kind: m.mediaAsset.kind as 'IMAGE' | 'VIDEO',
        });
      }

      const settings = (fresh.post.providerSettings ?? {}) as Record<string, unknown>;
      const input: PublishInput = {
        accessToken: tokens.accessToken,
        externalAccountId: fresh.socialAccount.externalAccountId,
        accountType: fresh.socialAccount.accountType,
        accountMetadata: {
          authorType: fresh.socialAccount.accountType === 'ORGANIZATION' ? 'organization' : 'person',
        },
        destination: fresh.destination,
        caption: fresh.post.caption,
        title: typeof settings.youtubeTitle === 'string' ? settings.youtubeTitle : undefined,
        media,
        settings,
        providerContainerId: fresh.providerContainerId ?? undefined,
        providerUploadId: fresh.providerUploadId ?? undefined,
        providerPostId: fresh.providerPostId ?? undefined,
      };

      const executeWithToken = async (accessToken: string): Promise<PublishResult> => {
        const currentInput = { ...input, accessToken };
        return mode === 'check' && adapter.checkPublishStatus
          ? await adapter.checkPublishStatus(currentInput)
          : await adapter.publish(currentInput);
      };

      let result: PublishResult;
      try {
        result = await executeWithToken(tokens.accessToken);
      } catch (err) {
        const pe = err instanceof ProviderError ? err : null;
        // HTTP 401 means the provider rejected this access token. Refresh once
        // under the shared DB lock + retry the original provider request once;
        // never retry permission, validation, rate-limit, or ambiguous errors.
        if (pe?.category !== 'AUTH' || !adapter.refresh || !tokens.refreshToken) throw err;
        const refreshed = await freshTokens(fresh.socialAccount, { forceRefresh: true });
        result = await executeWithToken(refreshed.accessToken);
      }

      if (result.outcome === 'PUBLISHED') {
        await this.prisma.postTarget.update({
          where: { id: fresh.id },
          data: {
            status: 'PUBLISHED',
            providerPostId: result.providerPostId ?? fresh.providerPostId,
            providerContainerId: result.providerContainerId ?? fresh.providerContainerId,
            providerUploadId: result.providerUploadId ?? fresh.providerUploadId,
            publishedAt: new Date(),
            nextAttemptAt: null,
            leaseOwner: null,
            leaseExpiresAt: null,
            lastError: null,
            lastErrorCategory: null,
          },
        });
        await this.closeAttempt(fresh.id, attemptNumber, 'SUCCEEDED', startedAt);
        await this.recalc(fresh.postId);
        logger.info({ targetId: fresh.id, provider: fresh.provider }, 'target published');
        return;
      }

      if (result.outcome === 'PROCESSING') {
        const next = new Date(Date.now() + 5 * 60 * 1000);
        await this.prisma.postTarget.update({
          where: { id: fresh.id },
          data: {
            status: 'PROCESSING',
            providerPostId: result.providerPostId ?? fresh.providerPostId,
            providerContainerId: result.providerContainerId ?? fresh.providerContainerId,
            providerUploadId: result.providerUploadId ?? fresh.providerUploadId,
            nextAttemptAt: next,
            leaseOwner: null,
            leaseExpiresAt: null,
            lastError: result.detail ?? null,
            lastErrorCategory: null,
          },
        });
        await this.closeAttempt(fresh.id, attemptNumber, 'STARTED', startedAt, result.detail);
        await this.scheduleCheck(fresh.id, fresh.postId, fresh.contentRevision, next);
        await this.recalc(fresh.postId);
        return;
      }

      // AWAITING_USER_ACTION: the provider needs the creator to finish in-app.
      await this.prisma.postTarget.update({
        where: { id: fresh.id },
        data: {
          status: 'AWAITING_USER_ACTION',
          providerUploadId: result.providerUploadId ?? fresh.providerUploadId,
          nextAttemptAt: null,
          leaseOwner: null,
          leaseExpiresAt: null,
          lastError: result.detail ?? 'Waiting for the account owner to finish in the provider app.',
          lastErrorCategory: null,
        },
      });
      await this.closeAttempt(fresh.id, attemptNumber, 'STARTED', startedAt, result.detail);
      await this.notify(fresh.post.workspaceId, 'PUBLISH_FAILED', 'Action needed in the social app', result.detail ?? 'Finish the post in the provider app.');
      await this.recalc(fresh.postId);
    } catch (err) {
      await this.finishFailure(fresh, attemptNumber, err, startedAt);
    }
  }

  private async finishFailure(target: any, attemptNumber: number, err: unknown, startedAt: number): Promise<void> {
    const pe = err instanceof ProviderError ? err : null;
    const category = pe?.category ?? 'UNKNOWN';
    const message = ((err as Error)?.message ?? 'Unknown error').slice(0, 500);
    const decision = classifyFailure(category as FailureCategory, pe?.httpStatus, attemptNumber, pe?.retryAfterSeconds);
    const canRetry = decision.retryable && attemptNumber < target.maxAttempts;

    if (category === 'AUTH') {
      await this.prisma.$transaction([
        this.prisma.socialAccount.update({ where: { id: target.socialAccountId }, data: { status: 'EXPIRED' } }),
        this.prisma.oauthCredential.updateMany({ where: { socialAccountId: target.socialAccountId }, data: { revokedAt: new Date() } }),
      ]);
    }

    let status: 'QUEUED' | 'FAILED' | 'NEEDS_RECONCILIATION' = 'FAILED';
    let nextAttemptAt: Date | null = null;
    if (decision.ambiguous) {
      status = 'NEEDS_RECONCILIATION';
    } else if (canRetry) {
      status = 'QUEUED';
      const jitter = Math.floor(Math.random() * 15);
      nextAttemptAt = new Date(Date.now() + (decision.backoffSeconds + jitter) * 1000);
    }

    await this.prisma.postTarget.update({
      where: { id: target.id },
      data: {
        status,
        lastError: message,
        lastErrorCategory: category === 'UNKNOWN' ? null : category,
        nextAttemptAt,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    await this.closeAttempt(
      target.id,
      attemptNumber,
      decision.ambiguous ? 'UNKNOWN' : 'FAILED',
      startedAt,
      message,
      category === 'UNKNOWN' ? null : category,
    );
    if (status === 'QUEUED' && nextAttemptAt) {
      await this.requeueLater(target.id, target.postId, target.contentRevision, nextAttemptAt);
    }
    if (status !== 'QUEUED') {
      const title =
        category === 'AUTH'
          ? `Reconnect ${target.provider}`
          : status === 'NEEDS_RECONCILIATION'
            ? 'Publishing result unknown'
            : `Post failed on ${target.provider}`;
      await this.notify(target.post.workspaceId, 'PUBLISH_FAILED', title, message);
    }
    await this.recalc(target.postId);
    logger.warn({ targetId: target.id, category, status }, 'target publish failed');
  }

  private async closeAttempt(
    targetId: string,
    attemptNumber: number,
    outcome: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN' | 'STARTED',
    startedAt: number,
    message?: string,
    category?: 'AUTH' | 'PERMISSION' | 'VALIDATION' | 'RATE_LIMIT' | 'PROVIDER_ERROR' | 'NETWORK' | 'UNKNOWN' | null,
  ): Promise<void> {
    await this.prisma.publishAttempt.updateMany({
      where: { postTargetId: targetId, attemptNumber },
      data: {
        outcome,
        errorMessage: message?.slice(0, 500) ?? null,
        errorCategory: category === null ? null : (category as any) ?? null,
        finishedAt: new Date(),
        latencyMs: Date.now() - startedAt,
      },
    });
  }

  private async releaseLease(targetId: string): Promise<void> {
    await this.prisma.postTarget.update({
      where: { id: targetId },
      data: { leaseOwner: null, leaseExpiresAt: null },
    });
  }

  private async requeueLater(targetId: string, postId: string, revision: number, at: Date): Promise<void> {
    await this.prisma.outboxEvent.create({
      data: {
        type: 'publish.target',
        aggregateType: 'PostTarget',
        aggregateId: targetId,
        payload: { targetId, postId, revision } as Prisma.InputJsonValue,
        availableAt: at,
      },
    });
  }

  private async scheduleCheck(targetId: string, postId: string, revision: number, at: Date): Promise<void> {
    await this.prisma.outboxEvent.create({
      data: {
        type: 'publish.target',
        aggregateType: 'PostTarget',
        aggregateId: targetId,
        payload: { targetId, postId, revision, mode: 'check' } as Prisma.InputJsonValue,
        availableAt: at,
      },
    });
  }

  private async notify(workspaceId: string, type: 'PUBLISH_FAILED' | 'PUBLISH_PARTIAL', title: string, body: string): Promise<void> {
    await this.prisma.notification.create({
      data: { workspaceId, type, title, body: body.slice(0, 500) },
    });
  }

  private async recalc(postId: string): Promise<void> {
    const post = await this.prisma.post.findUnique({ where: { id: postId }, include: { targets: true } });
    if (!post) return;
    const status = derivePostStatus({
      draft: post.status === 'DRAFT',
      status: post.status === 'CANCELLED' ? 'CANCELLED' : undefined,
      scheduledAt: post.scheduledAt,
      targets: post.targets,
    });
    await this.prisma.post.update({
      where: { id: postId },
      data: {
        status,
        ...(status === 'PUBLISHED' ? { publishedAt: post.publishedAt ?? new Date() } : {}),
      },
    });
    if (status === 'PARTIAL') {
      await this.notify(post.workspaceId, 'PUBLISH_PARTIAL', 'Post partly published', 'Some platforms succeeded and at least one failed. Retry only the failed platform.');
    }
  }
}
