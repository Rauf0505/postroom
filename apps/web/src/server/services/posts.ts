import { Prisma } from '@postroom/database';
import { PLATFORM_CAPABILITIES, Provider, derivePostStatus, Destination } from '@postroom/shared';
import { prisma } from '../prisma';
import { audit } from '../audit';
import type { AuthContext } from '../auth-context';
import { assertClientAccess, clientScope } from '../access';
import { enqueuePublish } from '../publishing/outbox';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors';

type PostWithRelations = Prisma.PostGetPayload<{
  include: {
    client: true;
    author: { select: { name: true } };
    media: { include: { mediaAsset: true }; orderBy: { position: 'asc' } };
    targets: { include: { socialAccount: true }; orderBy: { createdAt: 'asc' } };
  };
}>;

const POST_INCLUDE = {
  client: true,
  author: { select: { name: true } },
  media: { include: { mediaAsset: true }, orderBy: { position: 'asc' } },
  targets: { include: { socialAccount: true }, orderBy: { createdAt: 'asc' } },
} as const;

export interface PostInput {
  clientId: string;
  type: 'VIDEO' | 'PHOTO' | 'CAROUSEL';
  caption: string;
  scheduledAt?: string | null;
  timezone?: string;
  media: Array<{ mediaAssetId: string; position: number }>;
  targets: Array<{ socialAccountId: string; destination: Destination }>;
  providerSettings: Record<string, unknown>;
  publishNow: boolean;
  saveAsDraft: boolean;
}

export class PostsService {
  serialize(post: PostWithRelations) {
    return {
      id: post.id,
      clientId: post.clientId,
      clientName: post.client.name,
      clientHue: post.client.hue,
      authorName: post.author.name,
      type: post.type,
      caption: post.caption,
      status: post.status,
      scheduledAt: post.scheduledAt?.toISOString() ?? null,
      timezone: post.timezone,
      createdAt: post.createdAt.toISOString(),
      providerSettings: post.providerSettings as Record<string, unknown>,
      media: post.media.map((m) => ({
        id: m.mediaAsset.id,
        filename: m.mediaAsset.originalFilename,
        mimeType: m.mediaAsset.mimeType,
        kind: m.mediaAsset.kind,
        url: null as string | null,
      })),
      targets: post.targets.map((t) => ({
        id: t.id,
        socialAccountId: t.socialAccountId,
        provider: t.provider,
        destination: t.destination,
        accountName: t.socialAccount.accountName,
        status: t.status,
        lastError: t.lastError,
        lastErrorCategory: t.lastErrorCategory,
        attempts: t.attempts,
        maxAttempts: t.maxAttempts,
        providerPostId: t.providerPostId,
        publishedAt: t.publishedAt?.toISOString() ?? null,
      })),
    };
  }

  private async loadPost(id: string): Promise<PostWithRelations> {
    const post = await prisma.post.findUnique({ where: { id }, include: POST_INCLUDE });
    if (!post) throw new NotFoundError('Post not found.');
    return post;
  }

  async list(
    auth: AuthContext,
    filters: { page: number; pageSize: number; clientId?: string; status?: string; from?: string; to?: string },
  ) {
    if (filters.clientId) assertClientAccess(auth, filters.clientId);
    const where: Prisma.PostWhereInput = {
      workspaceId: auth.workspace.id,
      ...(auth.membership.role === 'ADMIN' ? {} : { clientId: { in: auth.clientIds } }),
      ...(filters.clientId ? { clientId: filters.clientId } : {}),
      ...(filters.status ? { status: filters.status as any } : {}),
      ...(filters.from || filters.to
        ? {
            scheduledAt: {
              ...(filters.from ? { gte: new Date(filters.from) } : {}),
              ...(filters.to ? { lte: new Date(filters.to) } : {}),
            },
          }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.post.findMany({
        where,
        include: POST_INCLUDE,
        orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
      }),
      prisma.post.count({ where }),
    ]);
    return { items: items.map((p) => this.serialize(p)), page: filters.page, pageSize: filters.pageSize, total };
  }

  async get(auth: AuthContext, id: string) {
    const post = await this.loadPost(id);
    if (post.workspaceId !== auth.workspace.id) throw new NotFoundError('Post not found.');
    assertClientAccess(auth, post.clientId);
    return this.serialize(post);
  }

  private async validate(auth: AuthContext, input: PostInput, opts: { strict: boolean; excludePostId?: string }) {
    const client = await prisma.client.findFirst({ where: { id: input.clientId, ...clientScope(auth) } });
    if (!client) throw new NotFoundError('Client not found.');
    if (client.archivedAt) throw new ForbiddenError('This client is archived.');
    assertClientAccess(auth, input.clientId);

    if (!input.targets.length) throw new BadRequestError('Select at least one platform.');
    const seen = new Set<string>();
    for (const target of input.targets) {
      const key = `${target.socialAccountId}:${target.destination}`;
      if (seen.has(key)) throw new BadRequestError('Duplicate target selected.');
      seen.add(key);
      const account = await prisma.socialAccount.findFirst({
        where: { id: target.socialAccountId, clientId: input.clientId, workspaceId: auth.workspace.id },
      });
      if (!account) throw new BadRequestError('One of the selected accounts does not belong to this client.');
      if (account.status === 'REVOKED') throw new BadRequestError(`${account.accountName} is disconnected. Reconnect it first.`);
      if (opts.strict && !['CONNECTED', 'EXPIRING'].includes(account.status)) {
        throw new BadRequestError(`${account.accountName} needs to be reconnected before publishing.`);
      }
      const caps = PLATFORM_CAPABILITIES[account.provider as Provider];
      if (!caps) throw new BadRequestError('Unsupported platform.');
      if (!caps.postTypes.includes(input.type)) {
        throw new BadRequestError(`${caps.label} does not support ${input.type.toLowerCase()} posts through this API.`);
      }
      if (target.destination === 'STORY' && !caps.supportsStory) {
        throw new BadRequestError(`${caps.label} does not support stories through this API.`);
      }
      if (caps.maxCaptionLength && input.caption.length > caps.maxCaptionLength) {
        throw new BadRequestError(`Caption is too long for ${caps.label} (${input.caption.length}/${caps.maxCaptionLength} characters).`);
      }
      if (account.provider === 'YOUTUBE' && !String(input.providerSettings.youtubeTitle ?? '').trim() && opts.strict) {
        throw new BadRequestError('YouTube requires a video title.');
      }
      if (account.provider === 'TIKTOK' && opts.strict && !input.providerSettings.tiktokPrivacy) {
        throw new BadRequestError('TikTok requires choosing a privacy level before publishing.');
      }
      if (account.provider === 'TIKTOK' && opts.strict && input.providerSettings.tiktokConsent !== true) {
        throw new BadRequestError('Explicit consent is required before sending content to TikTok.');
      }
    }

    const media = await prisma.mediaAsset.findMany({ where: { id: { in: input.media.map((m) => m.mediaAssetId) }, deletedAt: null } });
    if (media.length !== input.media.length) throw new BadRequestError('One or more media files were not found.');
    for (const m of media) {
      if (m.workspaceId !== auth.workspace.id || m.clientId !== input.clientId) {
        throw new BadRequestError('Media does not belong to this client.');
      }
      if (m.status === 'PENDING') throw new BadRequestError('Finish uploading all media before scheduling.');
    }
    const positions = input.media.map((m) => m.position);
    if (new Set(positions).size !== positions.length) throw new BadRequestError('Media positions must be unique.');
    if (opts.strict) {
      const need = input.type === 'CAROUSEL' ? 2 : 1;
      if (input.media.length < need) {
        throw new BadRequestError(
          input.type === 'CAROUSEL' ? 'A carousel needs at least 2 images.' : `Add a ${input.type === 'VIDEO' ? 'video' : 'photo'} first.`,
        );
      }
      if (input.type === 'CAROUSEL') {
        if (input.media.length > 10) throw new BadRequestError('A carousel supports at most 10 items.');
        if (media.some((m) => m.kind !== 'IMAGE')) throw new BadRequestError('Carousels accept images only.');
      }
      if (input.type === 'VIDEO' && media.some((m) => m.kind !== 'VIDEO')) throw new BadRequestError('Video posts need a video file.');
      if (input.type === 'PHOTO' && media.some((m) => m.kind !== 'IMAGE')) throw new BadRequestError('Photo posts need an image.');
      const storyTargets = input.targets.filter((t) => t.destination === 'STORY');
      if (storyTargets.length && input.media.length !== 1) throw new BadRequestError('Stories accept exactly one media item.');
    }
    return client;
  }

  private async createOutboxForTargets(
    tx: Prisma.TransactionClient,
    targets: Array<{ id: string }>,
    postId: string,
    revision: number,
    availableAt: Date,
  ) {
    for (const target of targets) {
      await enqueuePublish(tx, { targetId: target.id, postId, revision, availableAt });
    }
  }

  async create(auth: AuthContext, input: PostInput) {
    await this.validate(auth, input, { strict: !input.saveAsDraft });
    const draft = input.saveAsDraft;
    if (!draft && !input.publishNow && !input.scheduledAt) throw new BadRequestError('Choose a date and time, or publish now.');
    const scheduledAt = draft ? null : input.publishNow ? new Date() : new Date(input.scheduledAt as string);
    if (!draft && !input.publishNow && scheduledAt!.getTime() <= Date.now()) throw new BadRequestError('Pick a time in the future.');
    const client = await prisma.client.findUniqueOrThrow({ where: { id: input.clientId } });
    const targetAccounts = await prisma.socialAccount.findMany({
      where: { id: { in: input.targets.map((t) => t.socialAccountId) } },
      select: { id: true, provider: true },
    });
    const providerById = new Map(targetAccounts.map((a) => [a.id, a.provider as Provider]));

    const post = await prisma.$transaction(async (tx) => {
      const created = await tx.post.create({
        data: {
          workspaceId: auth.workspace.id,
          clientId: input.clientId,
          authorId: auth.user.id,
          type: input.type,
          caption: input.caption,
          status: draft ? 'DRAFT' : 'SCHEDULED',
          scheduledAt,
          timezone: input.timezone ?? client.timezone,
          providerSettings: input.providerSettings as Prisma.InputJsonValue,
          contentRevision: 1,
          media: { create: input.media.map((m) => ({ mediaAssetId: m.mediaAssetId, position: m.position })) },
          targets: {
            create: input.targets.map((t) => ({
              socialAccountId: t.socialAccountId,
              provider: providerById.get(t.socialAccountId) ?? 'FACEBOOK',
              destination: t.destination,
              status: 'QUEUED',
              contentRevision: 1,
              nextAttemptAt: draft ? null : scheduledAt,
            })),
          },
        },
        include: { targets: true },
      });
      if (!draft) await this.createOutboxForTargets(tx, created.targets, created.id, 1, scheduledAt as Date);
      return created;
    });

    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: draft ? 'post.draft' : 'post.schedule',
      objectType: 'Post',
      objectId: post.id,
      metadata: { type: input.type, targets: input.targets.length },
    });
    return this.serialize(await this.loadPost(post.id));
  }

  async update(auth: AuthContext, id: string, input: Partial<PostInput>) {
    const existing = await this.loadPost(id);
    if (existing.workspaceId !== auth.workspace.id) throw new NotFoundError('Post not found.');
    assertClientAccess(auth, existing.clientId);
    if (!['DRAFT', 'SCHEDULED'].includes(existing.status)) {
      throw new ConflictError('Only drafts and scheduled posts can be edited. Cancel the post first.');
    }
    if (existing.targets.some((t) => t.status !== 'QUEUED' && t.status !== 'CANCELLED')) {
      throw new ConflictError('This post has publishing activity and cannot be edited.');
    }

    const merged: PostInput = {
      clientId: existing.clientId,
      type: (input.type ?? existing.type) as PostInput['type'],
      caption: input.caption ?? existing.caption,
      scheduledAt: input.scheduledAt !== undefined ? input.scheduledAt : existing.scheduledAt?.toISOString(),
      timezone: input.timezone ?? existing.timezone,
      media: input.media ?? existing.media.map((m) => ({ mediaAssetId: m.mediaAssetId, position: m.position })),
      targets: input.targets ?? existing.targets.map((t) => ({ socialAccountId: t.socialAccountId, destination: t.destination })),
      providerSettings: input.providerSettings ?? (existing.providerSettings as Record<string, unknown>),
      publishNow: false,
      saveAsDraft: existing.status === 'DRAFT',
    };
    await this.validate(auth, merged, { strict: !merged.saveAsDraft, excludePostId: id });

    const scheduledAt = merged.saveAsDraft ? null : merged.scheduledAt ? new Date(merged.scheduledAt) : existing.scheduledAt;
    if (!merged.saveAsDraft && !scheduledAt) throw new BadRequestError('A scheduled post needs a date and time.');

    const revision = existing.contentRevision + 1;
    await prisma.$transaction(async (tx) => {
      await tx.postMedia.deleteMany({ where: { postId: id } });
      await tx.postTarget.deleteMany({ where: { postId: id, status: { in: ['QUEUED', 'CANCELLED'] } } });
      const accounts = await tx.socialAccount.findMany({ where: { id: { in: merged.targets.map((t) => t.socialAccountId) } } });
      const providerMap = new Map(accounts.map((a) => [a.id, a.provider as Provider]));
      await tx.postTarget.createMany({
        data: merged.targets.map((t) => ({
          postId: id,
          socialAccountId: t.socialAccountId,
          provider: providerMap.get(t.socialAccountId) ?? 'FACEBOOK',
          destination: t.destination,
          status: 'QUEUED' as const,
          contentRevision: revision,
          nextAttemptAt: merged.saveAsDraft ? null : scheduledAt,
        })),
      });
      await tx.postMedia.createMany({ data: merged.media.map((m) => ({ postId: id, mediaAssetId: m.mediaAssetId, position: m.position })) });
      await tx.post.update({
        where: { id },
        data: {
          type: merged.type,
          caption: merged.caption,
          timezone: merged.timezone,
          providerSettings: merged.providerSettings as Prisma.InputJsonValue,
          scheduledAt,
          contentRevision: revision,
          status: merged.saveAsDraft ? 'DRAFT' : 'SCHEDULED',
        },
      });
      if (!merged.saveAsDraft) {
        const targets = await tx.postTarget.findMany({ where: { postId: id, status: 'QUEUED' } });
        await this.createOutboxForTargets(tx, targets, id, revision, scheduledAt as Date);
      }
    });
    await audit.record({ workspaceId: auth.workspace.id, actorUserId: auth.user.id, action: 'post.update', objectType: 'Post', objectId: id });
    return this.serialize(await this.loadPost(id));
  }

  async schedule(auth: AuthContext, id: string, scheduledAt: string) {
    const post = await this.loadPost(id);
    if (post.workspaceId !== auth.workspace.id) throw new NotFoundError('Post not found.');
    assertClientAccess(auth, post.clientId);
    if (!['DRAFT', 'SCHEDULED'].includes(post.status)) throw new ConflictError('This post cannot be rescheduled.');
    if (post.targets.some((t) => ['PUBLISHED', 'UPLOADING', 'PROCESSING'].includes(t.status))) {
      throw new ConflictError('This post has publishing activity and cannot be rescheduled.');
    }
    const when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) throw new BadRequestError('Pick a time in the future.');
    await this.validate(
      auth,
      {
        clientId: post.clientId,
        type: post.type,
        caption: post.caption,
        scheduledAt,
        timezone: post.timezone,
        media: post.media.map((m) => ({ mediaAssetId: m.mediaAssetId, position: m.position })),
        targets: post.targets.map((t) => ({ socialAccountId: t.socialAccountId, destination: t.destination })),
        providerSettings: post.providerSettings as Record<string, unknown>,
        publishNow: false,
        saveAsDraft: false,
      },
      { strict: true },
    );

    await prisma.$transaction(async (tx) => {
      await tx.post.update({ where: { id }, data: { scheduledAt: when, status: 'SCHEDULED', cancelledAt: null } });
      await tx.postTarget.updateMany({
        where: { postId: id, status: { in: ['QUEUED', 'CANCELLED', 'FAILED', 'NEEDS_RECONCILIATION'] } },
        data: { status: 'QUEUED', nextAttemptAt: when, cancelledAt: null, lastError: null, lastErrorCategory: null },
      });
      const targets = await tx.postTarget.findMany({ where: { postId: id, status: 'QUEUED' } });
      await this.createOutboxForTargets(tx, targets, id, post.contentRevision, when);
    });
    return this.serialize(await this.loadPost(id));
  }

  async publishNow(auth: AuthContext, id: string) {
    const post = await this.loadPost(id);
    if (post.workspaceId !== auth.workspace.id) throw new NotFoundError('Post not found.');
    assertClientAccess(auth, post.clientId);
    if (!['DRAFT', 'SCHEDULED', 'FAILED', 'PARTIAL'].includes(post.status)) throw new ConflictError('This post cannot be published now.');
    if (post.targets.some((t) => ['PUBLISHED', 'UPLOADING', 'PROCESSING'].includes(t.status))) {
      throw new ConflictError('This post is already publishing or partly published. Retry the failed targets instead.');
    }
    await this.validate(
      auth,
      {
        clientId: post.clientId,
        type: post.type,
        caption: post.caption,
        timezone: post.timezone,
        media: post.media.map((m) => ({ mediaAssetId: m.mediaAssetId, position: m.position })),
        targets: post.targets.filter((t) => t.status !== 'CANCELLED').map((t) => ({ socialAccountId: t.socialAccountId, destination: t.destination })),
        providerSettings: post.providerSettings as Record<string, unknown>,
        publishNow: true,
        saveAsDraft: false,
      },
      { strict: true },
    );
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.post.update({ where: { id }, data: { scheduledAt: now, status: 'SCHEDULED', cancelledAt: null } });
      await tx.postTarget.updateMany({
        where: { postId: id, status: { in: ['QUEUED', 'FAILED', 'NEEDS_RECONCILIATION', 'CANCELLED'] } },
        data: { status: 'QUEUED', nextAttemptAt: now, cancelledAt: null, lastError: null, lastErrorCategory: null },
      });
      const targets = await tx.postTarget.findMany({ where: { postId: id, status: 'QUEUED' } });
      await this.createOutboxForTargets(tx, targets, id, post.contentRevision, now);
    });
    return this.serialize(await this.loadPost(id));
  }

  async cancel(auth: AuthContext, id: string) {
    const post = await this.loadPost(id);
    if (post.workspaceId !== auth.workspace.id) throw new NotFoundError('Post not found.');
    assertClientAccess(auth, post.clientId);
    if (post.targets.some((t) => ['UPLOADING', 'PROCESSING'].includes(t.status))) {
      throw new ConflictError('A target is publishing right now and cannot be safely cancelled.');
    }
    await prisma.$transaction(async (tx) => {
      await tx.postTarget.updateMany({
        where: { postId: id, status: { in: ['QUEUED', 'FAILED', 'NEEDS_RECONCILIATION', 'AWAITING_USER_ACTION'] } },
        data: { status: 'CANCELLED', cancelledAt: new Date(), nextAttemptAt: null },
      });
      await tx.post.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    });
    await audit.record({ workspaceId: auth.workspace.id, actorUserId: auth.user.id, action: 'post.cancel', objectType: 'Post', objectId: id });
    return this.serialize(await this.loadPost(id));
  }

  async remove(auth: AuthContext, id: string) {
    const post = await this.loadPost(id);
    if (post.workspaceId !== auth.workspace.id) throw new NotFoundError('Post not found.');
    assertClientAccess(auth, post.clientId);
    if (post.status !== 'DRAFT' || post.targets.some((t) => ['PUBLISHED', 'UPLOADING', 'PROCESSING'].includes(t.status))) {
      throw new ConflictError('Only drafts without publishing activity can be deleted. Use cancel for scheduled posts.');
    }
    await prisma.post.delete({ where: { id } });
    await audit.record({ workspaceId: auth.workspace.id, actorUserId: auth.user.id, action: 'post.delete', objectType: 'Post', objectId: id });
    return { ok: true };
  }

  async retryTarget(auth: AuthContext, targetId: string, confirmAfterReconnect: boolean) {
    const target = await prisma.postTarget.findUnique({ where: { id: targetId }, include: { post: true, socialAccount: true } });
    if (!target || target.post.workspaceId !== auth.workspace.id) throw new NotFoundError('Target not found.');
    assertClientAccess(auth, target.post.clientId);
    if (!['FAILED', 'NEEDS_RECONCILIATION', 'AWAITING_USER_ACTION'].includes(target.status)) {
      throw new ConflictError('Only failed targets can be retried.');
    }
    if (target.lastErrorCategory === 'AUTH') {
      if (target.socialAccount.status !== 'CONNECTED') throw new ConflictError('Reconnect the account before retrying this target.');
      if (!confirmAfterReconnect) throw new ConflictError('The account was reconnected. Confirm that you want to retry this post.');
    }
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.postTarget.update({
        where: { id: targetId },
        data: { status: 'QUEUED', nextAttemptAt: now, leaseOwner: null, leaseExpiresAt: null, lastError: null, lastErrorCategory: null },
      });
      await tx.post.update({ where: { id: target.postId }, data: { status: 'SCHEDULED', cancelledAt: null } });
      await enqueuePublish(tx, { targetId, postId: target.postId, revision: target.contentRevision, availableAt: now });
    });
    return { ok: true };
  }

  async recalcStatus(postId: string): Promise<void> {
    const post = await prisma.post.findUnique({ where: { id: postId }, include: { targets: true } });
    if (!post) return;
    const status = derivePostStatus({
      draft: post.status === 'DRAFT',
      status: post.status === 'CANCELLED' ? 'CANCELLED' : undefined,
      scheduledAt: post.scheduledAt,
      targets: post.targets,
    });
    await prisma.post.update({
      where: { id: postId },
      data: { status, publishedAt: status === 'PUBLISHED' ? post.publishedAt ?? new Date() : post.publishedAt },
    });
  }
}

export const postsService = new PostsService();
