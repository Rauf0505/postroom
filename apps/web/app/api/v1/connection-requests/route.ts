import { createConnectionRequestSchema } from '@postroom/shared';
import { oauthService } from '@/server/services/oauth';
import { requireAuth, requireCapability } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    return json(await oauthService.listConnectionRequests(auth));
  });
}

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'connectSocialAccounts');
    const input = parseBody(createConnectionRequestSchema, await readJson(req));
    return json(await oauthService.createConnectionRequest(auth, input.clientId, input.provider), 201);
  });
}
