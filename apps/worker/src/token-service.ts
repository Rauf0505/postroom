import type { OauthCredential, SocialAccount } from '@postroom/database';
import { getPrisma } from '@postroom/database';
import { createAdapter, ProviderError } from '@postroom/integrations';
import { decryptCredential, encryptTokens, DecryptedTokens } from './tokens';
import { logger } from './logger';

/**
 * Returns usable tokens for an account, refreshing under a database lock when
 * the provider supports it. Rotated tokens are stored atomically. Never
 * assumes refresh is available.
 */
export async function freshTokens(
  account: SocialAccount & { credential: OauthCredential | null },
  options: { forceRefresh?: boolean } = {},
): Promise<DecryptedTokens> {
  if (!account.credential || account.credential.revokedAt) {
    throw new Error('This account is not connected.');
  }
  const cred = account.credential;
  const tokens = decryptCredential(cred);
  const expired = Boolean(cred.expiresAt && cred.expiresAt.getTime() <= Date.now());
  const expiring = Boolean(cred.expiresAt && cred.expiresAt.getTime() < Date.now() + 5 * 60 * 1000);
  if (!expiring && !options.forceRefresh) return tokens;

  const adapter = createAdapter(account.provider as any, process.env);
  if (!adapter.refresh || !tokens.refreshToken) {
    if (expired || options.forceRefresh) {
      throw new ProviderError(
        'The access token cannot be refreshed without a valid refresh token. Reconnect the account.',
        'AUTH',
        false,
      );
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
    // Another worker is refreshing. A later retry can safely re-read the
    // atomically persisted credentials; never clear the other worker's lock.
    throw new ProviderError('Token refresh is in progress in another worker. Will retry.', 'RATE_LIMIT', true, 429);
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
    const message = err instanceof Error ? err.message : String(err);
    const pe = err instanceof ProviderError ? err : null;
    if (pe?.category === 'AUTH' || /invalid_grant|unauthorized_client|invalid_client|revoked/i.test(message)) {
      await prisma.$transaction([
        prisma.oauthCredential.update({ where: { socialAccountId: account.id }, data: { revokedAt: new Date() } }),
        prisma.socialAccount.update({ where: { id: account.id }, data: { status: 'EXPIRED' } }),
      ]);
    }
    throw err;
  }
}
