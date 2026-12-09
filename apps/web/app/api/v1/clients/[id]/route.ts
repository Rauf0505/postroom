import { updateClientSchema } from '@postroom/shared';
import { clientsService } from '@/server/services/clients';
import { requireAuth, requireCapability } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function GET(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const { id } = await ctx.params;
    return json(await clientsService.get(auth, id));
  });
}

export function PATCH(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'addClients');
    const { id } = await ctx.params;
    const input = parseBody(updateClientSchema, await readJson(req));
    return json(await clientsService.update(auth, id, input));
  });
}

export function DELETE(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'archiveClients');
    const { id } = await ctx.params;
    return json(await clientsService.archive(auth, id));
  });
}
