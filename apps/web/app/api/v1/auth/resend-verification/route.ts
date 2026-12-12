import { resendVerificationSchema } from '@postroom/shared';
import { authService } from '@/server/services/auth';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async (meta) => {
    const input = parseBody(resendVerificationSchema, await readJson(req));
    return json(await authService.resendVerification(input.email, meta));
  });
}
