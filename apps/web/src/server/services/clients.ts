import { isValidIanaTimezone } from '@postroom/shared';
import { prisma } from '../prisma';
import { audit } from '../audit';
import type { AuthContext } from '../auth-context';
import { clientScope } from '../access';
import { BadRequestError, NotFoundError } from '../errors';

export class ClientsService {
  private mapClient(c: any) {
    return {
      id: c.id,
      name: c.name,
      timezone: c.timezone,
      hue: c.hue,
      archivedAt: c.archivedAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
      accounts: (c.socialAccounts ?? []).map((a: any) => ({
        id: a.id,
        provider: a.provider,
        accountName: a.accountName,
        accountType: a.accountType,
        avatarUrl: a.avatarUrl,
        status: a.status,
        tokenExpiresAt: a.tokenExpiresAt?.toISOString() ?? null,
        lastVerifiedAt: a.lastVerifiedAt?.toISOString() ?? null,
      })),
      scheduledCount: c._count?.posts ?? 0,
    };
  }

  async list(auth: AuthContext) {
    const clients = await prisma.client.findMany({
      where: { ...clientScope(auth), archivedAt: null },
      include: {
        socialAccounts: { orderBy: { createdAt: 'asc' } },
        _count: { select: { posts: { where: { status: { in: ['SCHEDULED', 'PUBLISHING'] } } } } },
      },
      orderBy: { name: 'asc' },
    });
    return clients.map((c) => this.mapClient(c));
  }

  async get(auth: AuthContext, id: string) {
    const client = await prisma.client.findFirst({
      where: { id, ...clientScope(auth) },
      include: {
        socialAccounts: { orderBy: { createdAt: 'asc' } },
        _count: { select: { posts: { where: { status: { in: ['SCHEDULED', 'PUBLISHING'] } } } } },
      },
    });
    if (!client) throw new NotFoundError('Client not found.');
    return this.mapClient(client);
  }

  async create(auth: AuthContext, input: { name: string; timezone: string }) {
    if (!isValidIanaTimezone(input.timezone)) throw new BadRequestError('Invalid IANA timezone.');
    const count = await prisma.client.count({ where: { workspaceId: auth.workspace.id } });
    try {
      const client = await prisma.client.create({
        data: {
          workspaceId: auth.workspace.id,
          name: input.name,
          timezone: input.timezone,
          hue: (count * 47 + 20) % 360,
        },
        include: { socialAccounts: true, _count: { select: { posts: true } } },
      });
      await audit.record({
        workspaceId: auth.workspace.id,
        actorUserId: auth.user.id,
        action: 'client.create',
        objectType: 'Client',
        objectId: client.id,
      });
      return this.mapClient(client);
    } catch (err: any) {
      if (err?.code === 'P2002') throw new BadRequestError('A client with this name already exists.');
      throw err;
    }
  }

  async update(auth: AuthContext, id: string, input: { name?: string; timezone?: string }) {
    const existing = await prisma.client.findFirst({ where: { id, ...clientScope(auth) } });
    if (!existing) throw new NotFoundError('Client not found.');
    if (input.timezone && !isValidIanaTimezone(input.timezone)) throw new BadRequestError('Invalid IANA timezone.');
    const client = await prisma.client.update({
      where: { id },
      data: { name: input.name, timezone: input.timezone },
      include: { socialAccounts: true, _count: { select: { posts: true } } },
    });
    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: 'client.update',
      objectType: 'Client',
      objectId: id,
    });
    return this.mapClient(client);
  }

  async archive(auth: AuthContext, id: string) {
    const existing = await prisma.client.findFirst({ where: { id, ...clientScope(auth) } });
    if (!existing) throw new NotFoundError('Client not found.');
    await prisma.client.update({ where: { id }, data: { archivedAt: new Date() } });
    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: 'client.archive',
      objectType: 'Client',
      objectId: id,
    });
    return { ok: true };
  }

  async accounts(auth: AuthContext, id: string) {
    const client = await prisma.client.findFirst({ where: { id, ...clientScope(auth) }, include: { socialAccounts: true } });
    if (!client) throw new NotFoundError('Client not found.');
    return client.socialAccounts.map((a) => ({
      id: a.id,
      provider: a.provider,
      accountName: a.accountName,
      accountType: a.accountType,
      avatarUrl: a.avatarUrl,
      status: a.status,
      tokenExpiresAt: a.tokenExpiresAt?.toISOString() ?? null,
      lastVerifiedAt: a.lastVerifiedAt?.toISOString() ?? null,
    }));
  }
}

export const clientsService = new ClientsService();
