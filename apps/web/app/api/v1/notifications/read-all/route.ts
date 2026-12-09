import { prisma } from '@/server/prisma';
import { requireAuth } from '@/server/auth-context';
import { json, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    await prisma.notification.updateMany({
      where: { workspaceId: auth.workspace.id, readAt: null, OR: [{ userId: auth.user.id }, { userId: null }] },
      data: { readAt: new Date() },
    });
    return json({ ok: true });
  });
}
