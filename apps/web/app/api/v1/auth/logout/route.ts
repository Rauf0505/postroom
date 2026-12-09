import { authService } from '@/server/services/auth';
import { requireAuth } from '@/server/auth-context';
import { clearSessionCookies } from '@/server/cookies';
import { json, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    await authService.logout(auth.session.id);
    const res = json({ ok: true });
    clearSessionCookies(res);
    return res;
  });
}
