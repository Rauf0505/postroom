import { resetPasswordSchema } from '@postroom/shared';
import { authService } from '@/server/services/auth';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async () => {
    const input = parseBody(resetPasswordSchema, await readJson(req));
    return json('token' in input ? await authService.resetPassword(input.token, input.password) : await authService.resetPasswordWithCode(input.email, input.code, input.password));
  });
}
