import { updatePostSchema } from '@postroom/shared';
import { postsService } from '@/server/services/posts';
import { requireAuth } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function GET(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const { id } = await ctx.params;
    return json(await postsService.get(auth, id));
  });
}

export function PATCH(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const { id } = await ctx.params;
    const input = parseBody(updatePostSchema, await readJson(req));
    return json(await postsService.update(auth, id, input));
  });
}

export function DELETE(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const { id } = await ctx.params;
    return json(await postsService.remove(auth, id));
  });
}
