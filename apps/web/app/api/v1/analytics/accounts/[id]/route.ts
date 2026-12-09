import { analyticsQuerySchema } from '@postroom/shared';
import { analyticsService } from '@/server/services/analytics';
import { requireAuth } from '@/server/auth-context';
import { json, parseQuery, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function GET(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const { id } = await ctx.params;
    const q = parseQuery(analyticsQuerySchema, req.url);
    return json(await analyticsService.account(auth, id, q.range as 7 | 30));
  });
}
