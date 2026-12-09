import { z } from 'zod';
import { oauthService } from '@/server/services/oauth';
import { requireCapability } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

const startSchema = z.object({
  clientId: z.string().uuid().optional(),
  returnPath: z.string().max(300).optional(),
});

interface Ctx {
  params: Promise<{ provider: string }>;
}

export function POST(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'connectSocialAccounts');
    const { provider } = await ctx.params;
    const input = parseBody(startSchema, (await readJson(req)) ?? {});
    return json(await oauthService.start(auth, provider, input.clientId, input.returnPath));
  });
}
