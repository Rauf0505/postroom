import { oauthService } from '@/server/services/oauth';
import { requireCapability } from '@/server/auth-context';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ token: string }>;
}

/** `token` here is the connection request id (authenticated managers only). */
export function POST(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'connectSocialAccounts');
    const { token } = await ctx.params;
    return json(await oauthService.revokeConnectionRequest(auth, token));
  });
}
