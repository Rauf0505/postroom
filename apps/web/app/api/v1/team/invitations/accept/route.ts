import { acceptInvitationSchema } from '@postroom/shared';
import { teamService } from '@/server/services/team';
import { getEnv } from '@/server/env';
import { applySessionCookies } from '@/server/cookies';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async (meta) => {
    const input = parseBody(acceptInvitationSchema, await readJson(req));
    const { session, ...result } = await teamService.accept(input.token, { name: input.name, password: input.password }, meta);
    const res = json(result, 201);
    applySessionCookies(res, session, getEnv().COOKIE_SECURE);
    return res;
  });
}
