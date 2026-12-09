import { audit } from '@/server/audit';
import { requireCapability } from '@/server/auth-context';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'manageWorkspace');
    const take = Math.min(Number(new URL(req.url).searchParams.get('take')) || 50, 200);
    return json(await audit.list(auth.workspace.id, take));
  });
}
