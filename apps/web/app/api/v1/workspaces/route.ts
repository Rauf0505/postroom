import { prisma } from '@/server/prisma';
import { requireAuth } from '@/server/auth-context';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: auth.user.id },
      include: { workspace: true },
      orderBy: { createdAt: 'asc' },
    });
    return json(
      memberships.map((m) => ({
        id: m.workspace.id,
        name: m.workspace.name,
        slug: m.workspace.slug,
        timezone: m.workspace.timezone,
        role: m.role,
      })),
    );
  });
}
