import { analyticsQuerySchema } from '@postroom/shared';
import { analyticsService } from '@/server/services/analytics';
import { requireAuth } from '@/server/auth-context';
import { json, parseQuery, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const q = parseQuery(analyticsQuerySchema, req.url);
    return json(await analyticsService.overview(auth, q.range as 7 | 30, q.clientId));
  });
}
