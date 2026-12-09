import { authService } from '@/server/services/auth';
import { requireAuth } from '@/server/auth-context';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    return json(await authService.me(auth.user.id, auth.workspace.id));
  });
}
