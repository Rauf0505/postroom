import { clientsService } from '@/server/services/clients';
import { requireAuth } from '@/server/auth-context';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function GET(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const { id } = await ctx.params;
    return json(await clientsService.accounts(auth, id));
  });
}
