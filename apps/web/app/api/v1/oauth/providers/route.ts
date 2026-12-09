import { oauthService } from '@/server/services/oauth';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => json(oauthService.providersStatus()));
}
