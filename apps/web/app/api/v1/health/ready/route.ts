import { prisma } from '@/server/prisma';
import { getRedis } from '@/server/redis';
import { ApiError } from '@/server/errors';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      await getRedis().ping();
      return json({ status: 'ready', database: 'ok', redis: 'ok' });
    } catch (err) {
      throw new ApiError(503, `Not ready: ${(err as Error).message}`);
    }
  });
}
