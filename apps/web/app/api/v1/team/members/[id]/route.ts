import { updateMemberSchema } from '@postroom/shared';
import { teamService } from '@/server/services/team';
import { requireCapability } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function PATCH(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'assignClientAccess');
    const { id } = await ctx.params;
    const input = parseBody(updateMemberSchema, await readJson(req));
    return json(await teamService.updateMember(auth, id, input));
  });
}

export function DELETE(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'assignClientAccess');
    const { id } = await ctx.params;
    return json(await teamService.removeMember(auth, id));
  });
}
