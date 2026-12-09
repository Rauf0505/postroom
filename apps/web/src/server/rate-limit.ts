import { getRedis } from './redis';
import { TooManyRequestsError } from './errors';

/** Fixed-window rate limiter backed by Redis. */
export class RateLimitService {
  async consume(key: string, limit: number, windowSeconds: number): Promise<void> {
    const redis = getRedis();
    const bucket = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSeconds)}`;
    const count = await redis.incr(bucket);
    if (count === 1) await redis.expire(bucket, windowSeconds + 1);
    if (count > limit) throw new TooManyRequestsError();
  }
}

export const rateLimit = new RateLimitService();
