import argon2 from 'argon2';
import { prisma } from '../prisma';
import { crypto } from '../crypto';
import { mail } from '../mail';
import { rateLimit } from '../rate-limit';
import { audit } from '../audit';
import { getEnv } from '../env';
import type { IssuedSession } from '../cookies';
import { BadRequestError, ConflictError, UnauthorizedError } from '../errors';

const ARGON_OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export interface RequestMeta {
  ip: string;
  userAgent?: string;
}

export interface AuthResult {
  user: { id: string; name: string; email: string; emailVerified: boolean };
  workspace: { id: string; name: string; slug: string; timezone: string; role: string };
  session: IssuedSession;
}

/** Password auth, opaque server-side sessions and account recovery. */
export class AuthService {
  private ipHash(meta: RequestMeta): string {
    return crypto.hashToken(meta.ip);
  }

  private async issueSession(userId: string, meta: RequestMeta): Promise<IssuedSession> {
    const env = getEnv();
    const rawToken = crypto.randomToken(32);
    const csrfToken = crypto.randomToken(24);
    const ttlMs = env.SESSION_TTL_DAYS * 24 * 3600 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs);
    await prisma.session.create({
      data: {
        userId,
        tokenHash: crypto.hashToken(rawToken),
        csrfTokenHash: crypto.hashToken(csrfToken),
        expiresAt,
        userAgent: meta.userAgent,
        ipHash: this.ipHash(meta),
      },
    });
    return { rawToken, csrfToken, expiresAt, ttlMs };
  }

  async register(
    input: { name: string; email: string; password: string; workspaceName?: string },
    meta: RequestMeta,
  ): Promise<AuthResult & { verificationRequired: boolean }> {
    await rateLimit.consume(`register:${meta.ip}`, 10, 3600);
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) throw new ConflictError('An account with this email already exists.');

    const passwordHash = await argon2.hash(input.password, ARGON_OPTIONS);
    const slugBase =
      (input.workspaceName ?? `${input.name}'s workspace`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'workspace';
    const slug = `${slugBase}-${crypto.randomHex(3)}`;

    const { user, workspace } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { name: input.name, email: input.email, passwordHash } });
      const workspace = await tx.workspace.create({
        data: { name: input.workspaceName ?? `${input.name}'s workspace`, slug },
      });
      await tx.workspaceMember.create({ data: { workspaceId: workspace.id, userId: user.id, role: 'ADMIN' } });
      return { user, workspace };
    });

    await this.sendVerificationEmail(user.id, user.email, user.name);
    const session = await this.issueSession(user.id, meta);
    await audit.record({
      workspaceId: workspace.id,
      actorUserId: user.id,
      action: 'auth.register',
      objectType: 'User',
      objectId: user.id,
      ipHash: this.ipHash(meta),
    });
    return {
      user: { id: user.id, name: user.name, email: user.email, emailVerified: false },
      workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug, timezone: workspace.timezone, role: 'ADMIN' },
      session,
      verificationRequired: true,
    };
  }

  async login(input: { email: string; password: string }, meta: RequestMeta): Promise<AuthResult> {
    await rateLimit.consume(`login:${meta.ip}:${input.email}`, 10, 900);
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    const ok = user ? await argon2.verify(user.passwordHash, input.password).catch(() => false) : false;
    if (!user || !ok) throw new UnauthorizedError('Invalid email or password.');

    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: user.id },
      include: { workspace: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!membership) throw new UnauthorizedError('No workspace membership found.');

    const session = await this.issueSession(user.id, meta);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit.record({
      workspaceId: membership.workspaceId,
      actorUserId: user.id,
      action: 'auth.login',
      objectType: 'User',
      objectId: user.id,
      ipHash: this.ipHash(meta),
    });
    return {
      user: { id: user.id, name: user.name, email: user.email, emailVerified: Boolean(user.emailVerifiedAt) },
      workspace: {
        id: membership.workspace.id,
        name: membership.workspace.name,
        slug: membership.workspace.slug,
        timezone: membership.workspace.timezone,
        role: membership.role,
      },
      session,
    };
  }

  async logout(sessionId?: string): Promise<void> {
    if (sessionId) {
      await prisma.session.updateMany({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    }
  }

  async me(userId: string, workspaceId: string) {
    const membership = await prisma.workspaceMember.findFirst({
      where: { userId, workspaceId },
      include: { workspace: true },
    });
    if (!membership) throw new UnauthorizedError('Workspace membership not found.');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return {
      user: { id: user.id, name: user.name, email: user.email, emailVerified: Boolean(user.emailVerifiedAt) },
      workspace: {
        id: membership.workspace.id,
        name: membership.workspace.name,
        slug: membership.workspace.slug,
        timezone: membership.workspace.timezone,
        role: membership.role,
      },
    };
  }

  private async sendVerificationEmail(userId: string, email: string, name: string): Promise<void> {
    const token = crypto.randomToken(32);
    await prisma.emailVerificationToken.create({
      data: { userId, tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 24 * 3600 * 1000) },
    });
    const link = `${getEnv().APP_BASE_URL}/verify-email?token=${encodeURIComponent(token)}`;
    await mail.send({
      to: email,
      subject: 'Verify your Postroom email',
      text: `Hi ${name},\n\nVerify your email: ${link}\n\nThis link expires in 24 hours.`,
    });
  }

  async verifyEmail(token: string): Promise<{ verified: boolean }> {
    const record = await prisma.emailVerificationToken.findUnique({ where: { tokenHash: crypto.hashToken(token) } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestError('This verification link is invalid or expired.');
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } }),
      prisma.emailVerificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    ]);
    return { verified: true };
  }

  async forgotPassword(email: string, meta: RequestMeta): Promise<{ ok: true }> {
    await rateLimit.consume(`forgot:${meta.ip}:${email}`, 5, 3600);
    const user = await prisma.user.findUnique({ where: { email } });
    if (user) {
      const token = crypto.randomToken(32);
      await prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash: crypto.hashToken(token), expiresAt: new Date(Date.now() + 3600 * 1000) },
      });
      const link = `${getEnv().APP_BASE_URL}/reset-password?token=${encodeURIComponent(token)}`;
      await mail.send({
        to: user.email,
        subject: 'Reset your Postroom password',
        text: `Hi ${user.name},\n\nReset your password: ${link}\n\nThis link expires in 1 hour. If you did not request it, ignore this email.`,
      });
    }
    return { ok: true };
  }

  async resetPassword(token: string, password: string): Promise<{ ok: true }> {
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: crypto.hashToken(token) } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestError('This reset link is invalid or expired.');
    }
    const passwordHash = await argon2.hash(password, ARGON_OPTIONS);
    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      prisma.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  async createSessionForUser(userId: string, meta: RequestMeta): Promise<IssuedSession> {
    return this.issueSession(userId, meta);
  }

  static hashPassword(password: string): Promise<string> {
    return argon2.hash(password, ARGON_OPTIONS);
  }

  verifyPassword(hash: string, password: string): Promise<boolean> {
    return argon2.verify(hash, password).catch(() => false);
  }
}

export const authService = new AuthService();
