import { schedulePostSchema } from '@postroom/shared';
import { postsService } from '@/server/services/posts';
import { requireAuth } from '@/server/auth-context';
import { BadRequestError } from '@/server/errors';
import { json, parseBody, readJson, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string; action: string }>;
}

export function POST(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const { id, action } = await ctx.params;
    switch (action) {
      case 'publish':
        return json(await postsService.publishNow(auth, id), 201);
      case 'schedule': {
        const input = parseBody(schedulePostSchema, await readJson(req));
        return json(await postsService.schedule(auth, id, input.scheduledAt), 201);
      }
      case 'cancel':
        return json(await postsService.cancel(auth, id), 201);
      default:
        throw new BadRequestError('Unknown post action.');
    }
  });
}
