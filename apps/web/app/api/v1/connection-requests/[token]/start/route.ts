import { oauthService } from '@/server/services/oauth';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ token: string }>;
}

export function POST(req: Request, ctx: Ctx) {
  return route(req, async (meta) => {
    const { token } = await ctx.params;
    return json(await oauthService.startConnectionRequest(token, meta.ip));
  });
}
