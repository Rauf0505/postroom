import { prisma } from '@/server/prisma';
import { requireAuth } from '@/server/auth-context';
import { json, route } from '@/server/http';

interface Ctx {
  params: Promise<{ id: string }>;
}

export function POST(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const { id } = await ctx.params;
    await prisma.notification.updateMany({
      where: { id, workspaceId: auth.workspace.id, OR: [{ userId: auth.user.id }, { userId: null }] },
      data: { readAt: new Date() },
    });
    return json({ ok: true });
  });
}
