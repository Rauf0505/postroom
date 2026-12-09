import { mediaService } from '@/server/services/media';
import { requireAuth } from '@/server/auth-context';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const clientId = new URL(req.url).searchParams.get('clientId') ?? undefined;
    return json(await mediaService.list(auth, clientId));
  });
}
