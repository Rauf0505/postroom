import { teamService } from '@/server/services/team';
import { requireCapability } from '@/server/auth-context';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function DELETE(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'inviteTeamMembers');
    const { id } = await ctx.params;
    return json(await teamService.revokeInvitation(auth, id));
  });
}
