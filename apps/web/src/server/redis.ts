import Redis from 'ioredis';
import { getEnv } from './env';

const globalForRedis = globalThis as unknown as { postroomRedis?: Redis };

/** Lazily created shared Redis connection (safe during `next build`). */
export function getRedis(): Redis {
  if (!globalForRedis.postroomRedis) {
    const client = new Redis(getEnv().REDIS_URL, { maxRetriesPerRequest: 2 });
    client.on('error', (err) => {
      if (process.env.NODE_ENV !== 'test') console.warn(`[redis] ${err.message}`);
    });
    globalForRedis.postroomRedis = client;
  }
  return globalForRedis.postroomRedis;
}
