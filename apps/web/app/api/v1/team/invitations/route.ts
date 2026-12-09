import { inviteMemberSchema } from '@postroom/shared';
import { teamService } from '@/server/services/team';
import { requireAuth, requireCapability } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'inviteTeamMembers');
    const input = parseBody(inviteMemberSchema, await readJson(req));
    return json(await teamService.invite(auth, input), 201);
  });
}

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    return json(await teamService.invitations(auth));
  });
}
