import { createAdapter, TikTokAdapter } from '@postroom/integrations';
import { prisma } from '@/server/prisma';
import { crypto } from '@/server/crypto';
import { requireAuth } from '@/server/auth-context';
import { assertClientAccess } from '@/server/access';
import { json, route } from '@/server/http';
import { NotFoundError, ServiceUnavailableError } from '@/server/errors';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function GET(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const { id } = await ctx.params;
    const account = await prisma.socialAccount.findFirst({
      where: { id, workspaceId: auth.workspace.id, provider: 'TIKTOK' },
      include: { credential: true },
    });
    if (!account) throw new NotFoundError('TikTok account not found.');
    assertClientAccess(auth, account.clientId);
    if (!account.credential || account.credential.revokedAt) throw new NotFoundError('TikTok account is disconnected.');
    if (account.status !== 'CONNECTED') throw new ServiceUnavailableError('Reconnect TikTok before reading creator settings.');

    const adapter = createAdapter('TIKTOK', process.env);
    if (!(adapter instanceof TikTokAdapter) || !adapter.isConfigured()) {
      throw new ServiceUnavailableError('TikTok is not configured on this server.');
    }
    const accessToken = crypto.decrypt({
      ciphertext: account.credential.accessTokenEnc,
      iv: account.credential.accessTokenIv,
      tag: account.credential.accessTokenTag,
      keyVersion: account.credential.keyVersion,
    });
    return json(await adapter.queryCreatorInfo(accessToken));
  });
}
