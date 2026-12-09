import { verifyEmailSchema } from '@postroom/shared';
import { authService } from '@/server/services/auth';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async () => {
    const input = parseBody(verifyEmailSchema, await readJson(req));
    return json(await authService.verifyEmail(input.token));
  });
}
