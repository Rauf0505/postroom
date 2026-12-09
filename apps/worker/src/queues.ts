import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from './env';

export const QUEUE_NAME = 'postroom';
export const JOB_PUBLISH = 'publish.target';
export const JOB_CHECK = 'check.target';
export const JOB_ANALYTICS = 'analytics.sync';

let connection: IORedis | null = null;

/** BullMQ requires maxRetriesPerRequest: null on blocking connections. */
export function redisConnection(): IORedis {
  if (!connection) connection = new IORedis(env().REDIS_URL, { maxRetriesPerRequest: null });
  return connection;
}

let queue: Queue | null = null;

export function getQueue(): Queue {
  if (!queue) {
    queue = new Queue(QUEUE_NAME, {
      connection: redisConnection(),
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: { age: 24 * 3600 },
      },
    });
  }
  return queue;
}

export async function closeQueue(): Promise<void> {
  await queue?.close();
  queue = null;
  connection?.disconnect();
  connection = null;
}
