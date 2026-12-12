import { timingSafeEqual } from 'node:crypto';
import type { OneTimeCodePurpose } from '@postroom/database';
import { prisma } from '../prisma';
import { crypto } from '../crypto';
import { mail } from '../mail';
import { rateLimit } from '../rate-limit';
import { BadRequestError } from '../errors';
import { passwordResetEmail, verificationEmail } from '../email/templates';
import type { RequestMeta } from './auth';

const CODE_TTL_MS = 10 * 60 * 1000;

/**
 * Short numeric one-time codes for email verification and password reset.
 * Only the SHA-256 hash is stored; codes are single-use, expire after 10
 * minutes and lock after 5 failed attempts.
 */
export class OtpService {
  async issue(user: { id: string; email: string; name: string }, purpose: OneTimeCodePurpose, meta: RequestMeta): Promise<void> {
    await rateLimit.consume(`otp:issue:${meta.ip}:${user.email}:${purpose}`, 5, 3600);
    await rateLimit.consume(`otp:cooldown:${user.id}:${purpose}`, 1, 60);

    const code = crypto.randomDigits(6);
    await prisma.$transaction([
      prisma.oneTimeCode.updateMany({
        where: { userId: user.id, purpose, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      prisma.oneTimeCode.create({
        data: {
          userId: user.id,
          purpose,
          codeHash: crypto.hashToken(code),
          expiresAt: new Date(Date.now() + CODE_TTL_MS),
        },
      }),
    ]);

    const content =
      purpose === 'EMAIL_VERIFICATION'
        ? verificationEmail({ name: user.name, code })
        : passwordResetEmail({ name: user.name, code });
    await mail.send({ to: user.email, ...content });
  }

  /** Verifies a code and consumes it. Returns the owning user id. */
  async verify(email: string, purpose: OneTimeCodePurpose, code: string): Promise<{ userId: string }> {
    await rateLimit.consume(`otp:verify:${email}:${purpose}`, 10, 900);
    const invalid = () => new BadRequestError('That code is invalid or has expired. Request a new one.');

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw invalid();
    const record = await prisma.oneTimeCode.findFirst({
      where: { userId: user.id, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!record || record.expiresAt < new Date() || record.attempts >= record.maxAttempts) throw invalid();

    const provided = Buffer.from(crypto.hashToken(code), 'hex');
    const stored = Buffer.from(record.codeHash, 'hex');
    const matches = stored.length === provided.length && timingSafeEqual(stored, provided);
    if (!matches) {
      await prisma.oneTimeCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
      throw invalid();
    }

    await prisma.oneTimeCode.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
    return { userId: user.id };
  }
}

export const otp = new OtpService();
