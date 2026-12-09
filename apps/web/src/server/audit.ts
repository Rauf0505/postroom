import { Prisma } from '@postroom/database';
import { prisma } from './prisma';

export interface AuditEntry {
  workspaceId?: string | null;
  actorUserId?: string | null;
  action: string;
  objectType: string;
  objectId?: string | null;
  ipHash?: string | null;
  metadata?: Record<string, unknown>;
}

class AuditService {
  async record(entry: AuditEntry): Promise<void> {
    await prisma.auditLog.create({
      data: {
        workspaceId: entry.workspaceId ?? null,
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        objectType: entry.objectType,
        objectId: entry.objectId ?? null,
        ipHash: entry.ipHash ?? null,
        metadata: (entry.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  async list(workspaceId: string, take = 50) {
    return prisma.auditLog.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take,
      select: {
        id: true,
        action: true,
        objectType: true,
        objectId: true,
        createdAt: true,
        actor: { select: { id: true, name: true } },
      },
    });
  }
}

export const audit = new AuditService();
