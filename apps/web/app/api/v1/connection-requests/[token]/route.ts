import { oauthService } from '@/server/services/oauth';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ token: string }>;
}

export function GET(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const { token } = await ctx.params;
    return json(await oauthService.connectionRequestInfo(token));
  });
}
