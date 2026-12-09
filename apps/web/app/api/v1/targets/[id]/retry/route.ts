import { z } from 'zod';
import { postsService } from '@/server/services/posts';
import { requireAuth } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

const retrySchema = z.object({ confirmAfterReconnect: z.boolean().default(false) });

interface Ctx {
  params: Promise<{ id: string }>;
}

export function POST(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const { id } = await ctx.params;
    const input = parseBody(retrySchema, (await readJson(req)) ?? {});
    return json(await postsService.retryTarget(auth, id, input.confirmAfterReconnect), 201);
  });
}
