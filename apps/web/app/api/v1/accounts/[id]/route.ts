import { oauthService } from '@/server/services/oauth';
import { requireCapability } from '@/server/auth-context';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function DELETE(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'removeSocialAccounts');
    const { id } = await ctx.params;
    return json(await oauthService.disconnect(auth, id));
  });
}
