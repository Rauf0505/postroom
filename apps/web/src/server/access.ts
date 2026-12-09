import { Prisma } from '@postroom/database';
import { ForbiddenError, NotFoundError } from './errors';
import type { AuthContext } from './auth-context';

export function clientScope(auth: AuthContext): Prisma.ClientWhereInput {
  return {
    workspaceId: auth.workspace.id,
    ...(auth.membership.role === 'ADMIN' ? {} : { id: { in: auth.clientIds } }),
  };
}

export function assertClientAccess(auth: AuthContext, clientId: string): void {
  if (auth.membership.role === 'ADMIN') return;
  if (!auth.clientIds.includes(clientId)) throw new NotFoundError('Client not found.');
}

export function assertNotArchived(archivedAt: Date | null): void {
  if (archivedAt) throw new ForbiddenError('This client is archived.');
}
