import { Worker } from 'bullmq';
import { getPrisma } from '@postroom/database';
import { env } from './env';
import { logger } from './logger';
import { JOB_ANALYTICS, JOB_CHECK, JOB_PUBLISH, QUEUE_NAME, closeQueue, getQueue, redisConnection } from './queues';
import { OutboxDispatcher } from './dispatcher';
import { PublishProcessor } from './publisher';
import { Reconciler } from './reconciler';
import { AnalyticsSync } from './analytics';

async function main(): Promise<void> {
  const e = env();
  const prisma = getPrisma();
  await prisma.$connect();

  const dispatcher = new OutboxDispatcher();
  const reconciler = new Reconciler();
  const processor = new PublishProcessor();
  const analytics = new AnalyticsSync();

  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      if (job.name === JOB_PUBLISH || job.name === JOB_CHECK) {
        await processor.handle(job.data);
      } else if (job.name === JOB_ANALYTICS) {
        await analytics.run();
      }
    },
    {
      connection: redisConnection(),
      concurrency: e.WORKER_CONCURRENCY,
      lockDuration: 15 * 60 * 1000,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, name: job?.name, err: err.message }, 'worker job failed');
  });
  worker.on('error', (err) => logger.error({ err: err.message }, 'worker error'));

  dispatcher.start();
  reconciler.start();

  // Recurring analytics sync (BullMQ repeatable job, deduplicated by id).
  await getQueue().add(
    JOB_ANALYTICS,
    {},
    { repeat: { every: e.ANALYTICS_INTERVAL_MS }, jobId: 'analytics-sync' },
  );

  logger.info({ workerId: e.WORKER_ID ?? process.pid, concurrency: e.WORKER_CONCURRENCY }, 'Postroom worker started');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down worker');
    dispatcher.stop();
    reconciler.stop();
    await worker.close();
    await closeQueue();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main().catch((err) => {
  logger.error({ err: (err as Error).message }, 'worker crashed on startup');
  process.exit(1);
});
