import { getPrisma } from '@postroom/database';
import { createAdapter } from '@postroom/integrations';
import { freshTokens } from './token-service';
import { logger } from './logger';

/**
 * Pulls provider analytics into account_metrics snapshots. Metrics the
 * provider does not expose are simply absent (the API renders them null).
 * One account failing never blocks the others.
 */
export class AnalyticsSync {
  private readonly prisma = getPrisma();

  async run(): Promise<void> {
    const accounts = await this.prisma.socialAccount.findMany({
      where: { status: 'CONNECTED' },
      include: { credential: true },
      take: 200,
    });
    const now = new Date();
    const from = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    let synced = 0;

    for (const account of accounts) {
      if (!account.credential || account.credential.revokedAt) continue;
      const adapter = createAdapter(account.provider as any, process.env);
      if (!adapter.isConfigured()) continue;
      try {
        const tokens = await freshTokens(account);
        const samples = await adapter.fetchAccountMetrics({
          accessToken: tokens.accessToken,
          externalAccountId: account.externalAccountId,
          accountType: account.accountType,
          from,
          to: now,
        });
        for (const sample of samples) {
          if (sample.value === null) continue;
          await this.prisma.accountMetric.upsert({
            where: {
              socialAccountId_metricName_periodStart_periodEnd: {
                socialAccountId: account.id,
                metricName: sample.metricName,
                periodStart: sample.periodStart,
                periodEnd: sample.periodEnd,
              },
            },
            create: {
              socialAccountId: account.id,
              metricName: sample.metricName,
              value: BigInt(Math.round(sample.value)),
              periodStart: sample.periodStart,
              periodEnd: sample.periodEnd,
              measuredAt: sample.measuredAt,
              source: sample.source,
            },
            update: {
              value: BigInt(Math.round(sample.value)),
              measuredAt: sample.measuredAt,
              source: sample.source,
            },
          });
        }
        synced++;
      } catch (err) {
        logger.warn({ accountId: account.id, provider: account.provider, err: (err as Error).message }, 'analytics sync failed for account');
      }
    }
    logger.info({ accounts: accounts.length, synced }, 'analytics sync finished');
  }
}
