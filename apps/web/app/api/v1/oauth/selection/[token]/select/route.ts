import { oauthService, selectionSchema } from '@/server/services/oauth';
import { json, parseBody, readJson, route } from '@/server/http';

interface Ctx {
  params: Promise<{ token: string }>;
}

export function POST(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const { token } = await ctx.params;
    const input = parseBody(selectionSchema.omit({ selectionToken: true }), await readJson(req));
    return json(await oauthService.selectForConnectionSelection(token, input.externalAccountIds));
  });
}
