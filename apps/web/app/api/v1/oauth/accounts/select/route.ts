import { oauthService, selectionSchema } from '@/server/services/oauth';
import { requireCapability } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'connectSocialAccounts');
    const input = parseBody(selectionSchema, await readJson(req));
    return json(await oauthService.selectAccounts(auth, input.selectionToken, input.externalAccountIds));
  });
}
