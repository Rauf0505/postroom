import { prisma } from '../prisma';
import { crypto } from '../crypto';
import { mail } from '../mail';
import { audit } from '../audit';
import { getEnv } from '../env';
import type { IssuedSession } from '../cookies';
import type { AuthContext } from '../auth-context';
import { authService, AuthService } from './auth';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors';

export class TeamService {
  async list(auth: AuthContext) {
    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId: auth.workspace.id },
      include: { user: true, clientMembers: true },
      orderBy: { createdAt: 'asc' },
    });
    const isAdmin = auth.membership.role === 'ADMIN';
    return members.map((m) => ({
      id: m.id,
      userId: m.userId,
      name: m.user.name,
      email: isAdmin || m.userId === auth.user.id ? m.user.email : null,
      role: m.role,
      clientIds: isAdmin
        ? m.clientMembers.map((c) => c.clientId)
        : m.clientMembers.map((c) => c.clientId).filter((id) => auth.clientIds.includes(id)),
      isSelf: m.userId === auth.user.id,
    }));
  }

  async invite(auth: AuthContext, input: { email: string; role: 'ADMIN' | 'MANAGER' | 'EDITOR'; clientIds: string[] }) {
    const existingMember = await prisma.workspaceMember.findFirst({
      where: { workspaceId: auth.workspace.id, user: { email: input.email } },
    });
    if (existingMember) throw new ConflictError('This person is already a member.');

    const clientCount = await prisma.client.count({ where: { id: { in: input.clientIds }, workspaceId: auth.workspace.id } });
    if (clientCount !== input.clientIds.length) throw new BadRequestError('One or more clients are invalid.');

    const token = crypto.randomToken(32);
    const invitation = await prisma.invitation.create({
      data: {
        workspaceId: auth.workspace.id,
        email: input.email,
        role: input.role,
        clientIds: input.clientIds,
        tokenHash: crypto.hashToken(token),
        invitedById: auth.user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      },
    });
    const link = `${getEnv().APP_BASE_URL}/invite?token=${encodeURIComponent(token)}`;
    await mail.send({
      to: input.email,
      subject: `You are invited to ${auth.workspace.name} on Postroom`,
      text: `You have been invited to join ${auth.workspace.name} as ${input.role}.\n\nAccept the invitation: ${link}\n\nThis invitation expires in 7 days.`,
    });
    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: 'team.invite',
      objectType: 'Invitation',
      objectId: invitation.id,
      metadata: { role: input.role },
    });
    return { id: invitation.id, email: invitation.email, role: invitation.role, expiresAt: invitation.expiresAt.toISOString() };
  }

  async invitations(auth: AuthContext) {
    const invitations = await prisma.invitation.findMany({
      where: { workspaceId: auth.workspace.id, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    return invitations.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      clientIds: i.clientIds,
      status: i.expiresAt < new Date() ? 'EXPIRED' : i.status,
      expiresAt: i.expiresAt.toISOString(),
      createdAt: i.createdAt.toISOString(),
    }));
  }

  async revokeInvitation(auth: AuthContext, id: string) {
    const inv = await prisma.invitation.findFirst({ where: { id, workspaceId: auth.workspace.id } });
    if (!inv) throw new NotFoundError('Invitation not found.');
    await prisma.invitation.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date() } });
    return { ok: true };
  }

  async preview(token: string) {
    const inv = await prisma.invitation.findUnique({
      where: { tokenHash: crypto.hashToken(token) },
      include: { workspace: { select: { name: true } } },
    });
    if (!inv || inv.status !== 'PENDING' || inv.revokedAt || inv.expiresAt < new Date()) {
      throw new NotFoundError('This invitation is invalid or has expired.');
    }
    const existing = await prisma.user.findUnique({ where: { email: inv.email } });
    return {
      workspaceName: inv.workspace.name,
      email: inv.email.replace(/^(.{2}).*(@.*)$/, '$1***$2'),
      role: inv.role,
      hasAccount: Boolean(existing),
      expiresAt: inv.expiresAt.toISOString(),
    };
  }

  async accept(
    token: string,
    input: { name?: string; password: string },
    meta: { ip: string; userAgent?: string },
  ): Promise<{ ok: true; workspaceId: string; session: IssuedSession }> {
    const inv = await prisma.invitation.findUnique({ where: { tokenHash: crypto.hashToken(token) } });
    if (!inv || inv.status !== 'PENDING' || inv.revokedAt || inv.expiresAt < new Date()) {
      throw new NotFoundError('This invitation is invalid or has expired.');
    }
    const existing = await prisma.user.findUnique({ where: { email: inv.email } });
    let userId: string;
    if (existing) {
      const ok = await authService.verifyPassword(existing.passwordHash, input.password);
      if (!ok) throw new ForbiddenError('An account with this email already exists. Enter its password to join.');
      userId = existing.id;
    } else {
      if (!input.name) throw new BadRequestError('Enter your name.');
      const created = await prisma.user.create({
        data: { email: inv.email, name: input.name, passwordHash: await AuthService.hashPassword(input.password) },
      });
      userId = created.id;
    }

    const already = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: inv.workspaceId, userId } },
    });
    if (!already) {
      await prisma.$transaction(async (tx) => {
        const member = await tx.workspaceMember.create({ data: { workspaceId: inv.workspaceId, userId, role: inv.role } });
        if (inv.clientIds.length) {
          await tx.clientMember.createMany({
            data: inv.clientIds.map((clientId) => ({ clientId, workspaceMemberId: member.id })),
            skipDuplicates: true,
          });
        }
        await tx.invitation.update({ where: { id: inv.id }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
      });
    }
    const session = await authService.createSessionForUser(userId, meta);
    return { ok: true, workspaceId: inv.workspaceId, session };
  }

  async updateMember(
    auth: AuthContext,
    memberId: string,
    input: { role?: 'ADMIN' | 'MANAGER' | 'EDITOR'; clientIds?: string[] },
  ) {
    const member = await prisma.workspaceMember.findFirst({ where: { id: memberId, workspaceId: auth.workspace.id } });
    if (!member) throw new NotFoundError('Member not found.');

    if (member.role === 'ADMIN' && input.role && input.role !== 'ADMIN') {
      const admins = await prisma.workspaceMember.count({ where: { workspaceId: auth.workspace.id, role: 'ADMIN' } });
      if (admins <= 1) throw new ConflictError('The workspace must keep at least one admin.');
    }
    if (input.clientIds) {
      const count = await prisma.client.count({ where: { id: { in: input.clientIds }, workspaceId: auth.workspace.id } });
      if (count !== input.clientIds.length) throw new BadRequestError('One or more clients are invalid.');
    }

    await prisma.$transaction(async (tx) => {
      if (input.role) await tx.workspaceMember.update({ where: { id: memberId }, data: { role: input.role } });
      if (input.clientIds) {
        await tx.clientMember.deleteMany({ where: { workspaceMemberId: memberId } });
        if (input.clientIds.length) {
          await tx.clientMember.createMany({
            data: input.clientIds.map((clientId) => ({ clientId, workspaceMemberId: memberId })),
          });
        }
      }
    });
    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: 'team.update_member',
      objectType: 'WorkspaceMember',
      objectId: memberId,
      metadata: { role: input.role, clients: input.clientIds?.length },
    });
    return { ok: true };
  }

  async removeMember(auth: AuthContext, memberId: string) {
    const member = await prisma.workspaceMember.findFirst({ where: { id: memberId, workspaceId: auth.workspace.id } });
    if (!member) throw new NotFoundError('Member not found.');
    if (member.userId === auth.user.id) throw new BadRequestError('You cannot remove yourself.');
    if (member.role === 'ADMIN') {
      const admins = await prisma.workspaceMember.count({ where: { workspaceId: auth.workspace.id, role: 'ADMIN' } });
      if (admins <= 1) throw new ConflictError('The workspace must keep at least one admin.');
    }
    await prisma.workspaceMember.delete({ where: { id: memberId } });
    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: 'team.remove_member',
      objectType: 'WorkspaceMember',
      objectId: memberId,
    });
    return { ok: true };
  }
}

export const teamService = new TeamService();
