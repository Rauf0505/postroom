import { teamService } from '@/server/services/team';
import { requireAuth, requireCapability } from '@/server/auth-context';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    return json(await teamService.list(auth));
  });
}
