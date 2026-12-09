import { loginSchema } from '@postroom/shared';
import { authService } from '@/server/services/auth';
import { getEnv } from '@/server/env';
import { applySessionCookies } from '@/server/cookies';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async (meta) => {
    const input = parseBody(loginSchema, await readJson(req));
    const { session, ...result } = await authService.login(input, meta);
    const res = json(result);
    applySessionCookies(res, session, getEnv().COOKIE_SECURE);
    return res;
  });
}
