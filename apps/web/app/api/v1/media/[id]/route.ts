import { mediaService } from '@/server/services/media';
import { requireAuth } from '@/server/auth-context';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function DELETE(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const { id } = await ctx.params;
    return json(await mediaService.remove(auth, id));
  });
}
