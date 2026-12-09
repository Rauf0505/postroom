import { prisma } from '../prisma';
import type { AuthContext } from '../auth-context';
import { assertClientAccess } from '../access';
import { NotFoundError } from '../errors';

interface MetricRow {
  metricName: string;
  value: bigint | null;
  periodStart: Date;
  periodEnd: Date;
  measuredAt: Date;
  source: string;
}

const STALE_AFTER_MS = 3 * 24 * 3600 * 1000;

export class AnalyticsService {
  private accountScope(auth: AuthContext, clientId?: string) {
    return {
      workspaceId: auth.workspace.id,
      status: { not: 'REVOKED' as const },
      ...(clientId ? { clientId } : auth.membership.role === 'ADMIN' ? {} : { clientId: { in: auth.clientIds } }),
    };
  }

  private computeAccount(account: any, metrics: MetricRow[], postCount: number, range: number) {
    const now = new Date();
    const from = new Date(now.getTime() - range * 24 * 3600 * 1000);
    const byMetric = new Map<string, MetricRow[]>();
    for (const m of metrics) {
      const list = byMetric.get(m.metricName) ?? [];
      list.push(m);
      byMetric.set(m.metricName, list);
    }
    const num = (v: bigint | null) => (v === null ? null : Number(v));
    const latest = (name: string) => {
      const rows = byMetric.get(name);
      return rows?.length ? num(rows[rows.length - 1].value) : null;
    };
    const beforeRange = (name: string) => {
      const rows = byMetric.get(name)?.filter((r) => r.periodEnd <= from);
      return rows?.length ? num(rows[rows.length - 1].value) : null;
    };
    const sum = (name: string) => {
      const rows = byMetric.get(name);
      if (!rows?.length) return null;
      return rows.reduce((acc, r) => acc + (num(r.value) ?? 0), 0);
    };

    const followers = latest('followers');
    const previousFollowers = beforeRange('followers');
    const change = followers !== null && previousFollowers !== null ? followers - previousFollowers : null;
    // Daily unique reach is never summed into period-unique reach.
    const reach = latest('reach_period_unique');
    const impressions = sum('impressions');
    const engagements = sum('post_engagements');
    const engagementRate =
      engagements !== null && impressions !== null && impressions > 0 ? Number(((engagements / impressions) * 100).toFixed(2)) : null;

    const seriesSource = byMetric.get('reach_unique') ?? byMetric.get('followers') ?? [];
    const series = seriesSource.map((r) => ({ date: r.periodEnd.toISOString().slice(0, 10), value: num(r.value) ?? 0 }));

    const latestMeasured = metrics.reduce<Date | null>((acc, m) => (!acc || m.measuredAt > acc ? m.measuredAt : acc), null);
    const stale = !latestMeasured || now.getTime() - latestMeasured.getTime() > STALE_AFTER_MS || account.status !== 'CONNECTED';

    return {
      accountId: account.id,
      provider: account.provider,
      clientId: account.clientId,
      clientName: account.client.name,
      accountName: account.accountName,
      followers,
      reach,
      engagementRate,
      posts: postCount,
      change,
      series,
      stale,
      unavailable: metrics.length === 0,
      metrics: { impressions, engagements, views: sum('views'), dailyReachSum: sum('reach_unique') },
    };
  }

  async overview(auth: AuthContext, range: 7 | 30, clientId?: string) {
    if (clientId) assertClientAccess(auth, clientId);
    const accounts = await prisma.socialAccount.findMany({
      where: this.accountScope(auth, clientId),
      include: { client: { select: { name: true } } },
    });
    const now = new Date();
    const from = new Date(now.getTime() - range * 24 * 3600 * 1000);
    const accountIds = accounts.map((a) => a.id);
    const metrics = accountIds.length
      ? await prisma.accountMetric.findMany({
          where: { socialAccountId: { in: accountIds }, periodEnd: { gte: new Date(from.getTime() - 14 * 24 * 3600 * 1000), lte: now } },
          orderBy: { periodEnd: 'asc' },
        })
      : [];
    const postCounts = accountIds.length
      ? await prisma.postTarget.groupBy({
          by: ['socialAccountId'],
          where: { socialAccountId: { in: accountIds }, status: 'PUBLISHED', publishedAt: { gte: from } },
          _count: { _all: true },
        })
      : [];
    const countMap = new Map(postCounts.map((p) => [p.socialAccountId, p._count._all]));

    const rows = accounts.map((a) =>
      this.computeAccount(a, metrics.filter((m) => m.socialAccountId === a.id) as MetricRow[], countMap.get(a.id) ?? 0, range),
    );

    const followers = rows.some((r) => r.followers !== null) ? rows.reduce((acc, r) => acc + (r.followers ?? 0), 0) : null;
    const reach = rows.length && rows.every((r) => r.reach !== null) ? rows.reduce((acc, r) => acc + (r.reach ?? 0), 0) : null;
    const rates = rows.map((r) => r.engagementRate).filter((x): x is number => x !== null);
    const posts = rows.reduce((acc, r) => acc + r.posts, 0);

    return {
      range,
      generatedAt: now.toISOString(),
      accounts: rows,
      totals: {
        followers,
        reach,
        averageEngagement: rates.length ? Number((rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(2)) : null,
        posts,
      },
      notes: [
        'All numbers come from stored provider metric snapshots. Missing metrics are null, never estimated.',
        'Total followers is the sum of audience counts across accounts and platforms, not unique people.',
        'Period-unique reach is only shown when the provider supplies it. Daily unique reach is never summed into a period total because people would be counted more than once.',
        'Engagement rate = post engagements ÷ impressions × 100 (only when impressions are available).',
      ],
    };
  }

  async account(auth: AuthContext, id: string, range: 7 | 30) {
    const account = await prisma.socialAccount.findFirst({
      where: { id, workspaceId: auth.workspace.id },
      include: { client: { select: { name: true } } },
    });
    if (!account) throw new NotFoundError('Account not found.');
    assertClientAccess(auth, account.clientId);
    const now = new Date();
    const from = new Date(now.getTime() - range * 24 * 3600 * 1000);
    const [metrics, postCount, postMetrics] = await Promise.all([
      prisma.accountMetric.findMany({
        where: { socialAccountId: id, periodEnd: { gte: new Date(from.getTime() - 14 * 24 * 3600 * 1000), lte: now } },
        orderBy: { periodEnd: 'asc' },
      }),
      prisma.postTarget.count({ where: { socialAccountId: id, status: 'PUBLISHED', publishedAt: { gte: from } } }),
      prisma.postMetric.findMany({
        where: { postTarget: { socialAccountId: id }, measuredAt: { gte: from } },
        orderBy: { measuredAt: 'desc' },
        take: 100,
      }),
    ]);
    const summary = this.computeAccount(account, metrics as MetricRow[], postCount, range);
    return {
      ...summary,
      metricSamples: metrics.map((m) => ({
        metricName: m.metricName,
        value: m.value === null ? null : Number(m.value),
        periodStart: m.periodStart.toISOString(),
        periodEnd: m.periodEnd.toISOString(),
        measuredAt: m.measuredAt.toISOString(),
        source: m.source,
      })),
      postMetrics: postMetrics.map((m) => ({
        metricName: m.metricName,
        value: m.value === null ? null : Number(m.value),
        measuredAt: m.measuredAt.toISOString(),
        source: m.source,
      })),
    };
  }
}

export const analyticsService = new AnalyticsService();
