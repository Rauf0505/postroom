import { prisma } from '../prisma';
import type { AuthContext } from '../auth-context';
import { assertClientAccess } from '../access';
import { postsService } from './posts';
import { clientsService } from './clients';
import { BadRequestError } from '../errors';

const POST_INCLUDE = {
  client: true,
  author: { select: { name: true } },
  media: { include: { mediaAsset: true }, orderBy: { position: 'asc' } },
  targets: { include: { socialAccount: true }, orderBy: { createdAt: 'asc' } },
} as const;

export class DashboardService {
  private clientFilter(auth: AuthContext) {
    return auth.membership.role === 'ADMIN' ? {} : { clientId: { in: auth.clientIds } };
  }

  async dashboard(auth: AuthContext) {
    const scope = { workspaceId: auth.workspace.id, ...this.clientFilter(auth) };
    const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);

    const [scheduled, publishedThisWeek, failedTargets, loginsToRenew, attentionPosts, nextPosts, clients] = await Promise.all([
      prisma.post.count({ where: { ...scope, status: { in: ['SCHEDULED', 'PUBLISHING'] } } }),
      prisma.postTarget.count({
        where: { status: 'PUBLISHED', publishedAt: { gte: weekAgo }, post: { workspaceId: auth.workspace.id, ...this.clientFilter(auth) } },
      }),
      prisma.postTarget.count({
        where: {
          status: { in: ['FAILED', 'NEEDS_RECONCILIATION', 'AWAITING_USER_ACTION'] },
          post: { workspaceId: auth.workspace.id, ...this.clientFilter(auth) },
        },
      }),
      prisma.socialAccount.count({
        where: {
          workspaceId: auth.workspace.id,
          status: { in: ['EXPIRING', 'EXPIRED', 'ERROR'] },
          ...(auth.membership.role === 'ADMIN' ? {} : { clientId: { in: auth.clientIds } }),
        },
      }),
      prisma.post.findMany({
        where: { ...scope, targets: { some: { status: { in: ['FAILED', 'NEEDS_RECONCILIATION', 'AWAITING_USER_ACTION'] } } } },
        include: POST_INCLUDE,
        orderBy: { updatedAt: 'desc' },
        take: 8,
      }),
      prisma.post.findMany({
        where: { ...scope, status: { in: ['SCHEDULED', 'PUBLISHING'] }, scheduledAt: { lte: new Date(Date.now() + 48 * 3600 * 1000) } },
        include: POST_INCLUDE,
        orderBy: { scheduledAt: 'asc' },
        take: 12,
      }),
      clientsService.list(auth),
    ]);

    return {
      scheduled,
      publishedThisWeek,
      failed: failedTargets,
      loginsToRenew,
      needsAttention: attentionPosts.map((p) => postsService.serialize(p as any)),
      next48Hours: nextPosts.map((p) => postsService.serialize(p as any)),
      clients,
    };
  }

  async calendar(auth: AuthContext, input: { from: string; to: string; clientId?: string }) {
    if (input.clientId) assertClientAccess(auth, input.clientId);
    const from = new Date(input.from);
    const to = new Date(input.to);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new BadRequestError('Invalid calendar range.');
    const posts = await prisma.post.findMany({
      where: {
        workspaceId: auth.workspace.id,
        ...(auth.membership.role === 'ADMIN' ? {} : { clientId: { in: auth.clientIds } }),
        ...(input.clientId ? { clientId: input.clientId } : {}),
        scheduledAt: { gte: from, lte: to },
        status: { not: 'DRAFT' },
      },
      include: POST_INCLUDE,
      orderBy: { scheduledAt: 'asc' },
    });
    return { posts: posts.map((p) => postsService.serialize(p as any)) };
  }
}

export const dashboardService = new DashboardService();
