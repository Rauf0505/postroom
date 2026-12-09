import type { OauthCredential, SocialAccount } from '@postroom/database';
import { getPrisma } from '@postroom/database';
import { createAdapter } from '@postroom/integrations';
import { decryptCredential, encryptTokens, DecryptedTokens } from './tokens';
import { logger } from './logger';

/**
 * Returns usable tokens for an account, refreshing under a database lock when
 * the provider supports it. Rotated tokens are stored atomically. Never
 * assumes refresh is available.
 */
export async function freshTokens(
  account: SocialAccount & { credential: OauthCredential | null },
): Promise<DecryptedTokens> {
  if (!account.credential || account.credential.revokedAt) {
    throw new Error('This account is not connected.');
  }
  const cred = account.credential;
  const tokens = decryptCredential(cred);
  const expiring = cred.expiresAt && cred.expiresAt.getTime() < Date.now() + 5 * 60 * 1000;
  if (!expiring) return tokens;

  const adapter = createAdapter(account.provider as any, process.env);
  if (!adapter.refresh || !tokens.refreshToken) {
    if (cred.expiresAt && cred.expiresAt.getTime() <= Date.now()) {
      throw new Error('The access token expired and cannot be refreshed. Reconnect the account.');
    }
    return tokens;
  }

  const prisma = getPrisma();
  // Lock so concurrent jobs cannot double-refresh a rotating token.
  const locked = await prisma.$executeRaw`
    UPDATE "OauthCredential"
    SET "refreshLockedUntil" = now() + interval '2 minutes'
    WHERE "socialAccountId" = ${account.id}::uuid
      AND ("refreshLockedUntil" IS NULL OR "refreshLockedUntil" < now())
  `;
  if (locked !== 1) {
    throw new Error('Token refresh is in progress in another worker. Will retry.');
  }
  try {
    const refreshed = await adapter.refresh(tokens);
    const enc = encryptTokens({ accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken ?? tokens.refreshToken });
    await prisma.$transaction([
      prisma.oauthCredential.update({
        where: { socialAccountId: account.id },
        data: { ...enc, expiresAt: refreshed.expiresAt ?? null, lastRefreshedAt: new Date(), refreshLockedUntil: null },
      }),
      prisma.socialAccount.update({
        where: { id: account.id },
        data: { tokenExpiresAt: refreshed.expiresAt ?? null, status: 'CONNECTED' },
      }),
    ]);
    logger.info({ accountId: account.id }, 'refreshed provider token');
    return { accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken ?? tokens.refreshToken, scopes: refreshed.scopes };
  } catch (err) {
    await prisma.oauthCredential.update({
      where: { socialAccountId: account.id },
      data: { refreshLockedUntil: null },
    });
    const message = (err as Error).message;
    if (/invalid_grant|expired|revoked|reconnect/i.test(message)) {
      await prisma.$transaction([
        prisma.oauthCredential.update({ where: { socialAccountId: account.id }, data: { revokedAt: new Date() } }),
        prisma.socialAccount.update({ where: { id: account.id }, data: { status: 'EXPIRED' } }),
      ]);
    }
    throw err;
  }
}
