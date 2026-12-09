import { can, Capability } from '@postroom/shared';
import { prisma } from './prisma';
import { crypto } from './crypto';
import { CSRF_COOKIE, SESSION_COOKIE, parseCookies } from './cookies';
import { ForbiddenError, UnauthorizedError } from './errors';

export interface AuthContext {
  user: { id: string; name: string; email: string; emailVerifiedAt: Date | null };
  session: { id: string; csrfTokenHash: string; expiresAt: Date };
  membership: { id: string; workspaceId: string; userId: string; role: 'ADMIN' | 'MANAGER' | 'EDITOR' };
  workspace: { id: string; name: string; slug: string; timezone: string };
  clientIds: string[];
}

/** Loads the session (if any) and the active workspace membership. */
export async function loadAuth(req: Request): Promise<AuthContext | null> {
  const cookies = parseCookies(req.headers.get('cookie'));
  const raw = cookies[SESSION_COOKIE];
  if (!raw) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: crypto.hashToken(raw) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;

  const requestedWorkspace = req.headers.get('x-workspace-id') ?? undefined;
  const membership = await prisma.workspaceMember.findFirst({
    where: { userId: session.userId, ...(requestedWorkspace ? { workspaceId: requestedWorkspace } : {}) },
    include: { workspace: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!membership) return null;

  const clientMembers = await prisma.clientMember.findMany({
    where: { workspaceMemberId: membership.id },
    select: { clientId: true },
  });

  if (Date.now() - session.lastUsedAt.getTime() > 60_000) {
    void prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }

  return {
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      emailVerifiedAt: session.user.emailVerifiedAt,
    },
    session: { id: session.id, csrfTokenHash: session.csrfTokenHash, expiresAt: session.expiresAt },
    membership: {
      id: membership.id,
      workspaceId: membership.workspaceId,
      userId: membership.userId,
      role: membership.role,
    },
    workspace: {
      id: membership.workspace.id,
      name: membership.workspace.name,
      slug: membership.workspace.slug,
      timezone: membership.workspace.timezone,
    },
    clientIds: clientMembers.map((m) => m.clientId),
  };
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Requires a session and validates CSRF (double submit + session hash) for
 * unsafe methods.
 */
export async function requireAuth(req: Request, opts: { csrf?: boolean } = {}): Promise<AuthContext> {
  const auth = await loadAuth(req);
  if (!auth) throw new UnauthorizedError();
  const checkCsrf = opts.csrf !== false && !SAFE.has(req.method);
  if (checkCsrf) {
    const cookies = parseCookies(req.headers.get('cookie'));
    const header = req.headers.get('x-csrf-token');
    const cookie = cookies[CSRF_COOKIE];
    if (!header || !cookie || header !== cookie || crypto.hashToken(header) !== auth.session.csrfTokenHash) {
      throw new ForbiddenError('CSRF validation failed.');
    }
  }
  return auth;
}

export async function requireCapability(req: Request, capability: Capability): Promise<AuthContext> {
  const auth = await requireAuth(req);
  if (!can(auth.membership.role, capability)) {
    throw new ForbiddenError(`Your role does not allow: ${capability}.`);
  }
  return auth;
}
