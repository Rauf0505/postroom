import { z } from 'zod';
import { PROVIDER_LABELS, PROVIDERS, Provider } from '@postroom/shared';
import { createAdapter, DiscoveredAccount, OAuthTokens, pkceChallenge, ProviderAdapter } from '@postroom/integrations';
import { prisma } from '../prisma';
import { crypto, EncryptedValue } from '../crypto';
import { getRedis } from '../redis';
import { audit } from '../audit';
import { rateLimit } from '../rate-limit';
import { getEnv } from '../env';
import type { AuthContext } from '../auth-context';
import { assertClientAccess } from '../access';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError } from '../errors';

const STATE_TTL_MS = 10 * 60 * 1000;
const SELECTION_TTL_SECONDS = 10 * 60;

export const selectionSchema = z.object({
  selectionToken: z.string().min(20).max(200),
  externalAccountIds: z.array(z.string().min(1).max(200)).min(1).max(10),
});

interface SelectionContext {
  workspaceId: string;
  clientId: string;
  provider: Provider;
  initiatorUserId: string;
  connectionRequestId?: string;
  tokens: EncryptedValue;
  accounts: DiscoveredAccount[];
  createdAt: string;
}

/** OAuth authorization, account discovery/selection and connection lifecycle. */
export class OauthService {
  private adapter(provider: Provider): ProviderAdapter {
    return createAdapter(provider, process.env);
  }

  private requireAdapter(provider: Provider): ProviderAdapter {
    const adapter = this.adapter(provider);
    if (!adapter.isConfigured()) {
      throw new ServiceUnavailableError(
        `${PROVIDER_LABELS[provider]} is not configured on this server. Ask an administrator to add developer credentials.`,
      );
    }
    return adapter;
  }

  static providerFromParam(param: string): Provider {
    const upper = param.toUpperCase() as Provider;
    if (!(PROVIDERS as readonly string[]).includes(upper)) throw new BadRequestError('Unknown provider.');
    return upper;
  }

  private supportsPkce(provider: Provider): boolean {
    return provider === 'TIKTOK' || provider === 'YOUTUBE';
  }

  private selectionKey(token: string): string {
    return `oauth:selection:${crypto.hashToken(token)}`;
  }

  private async storeSelection(context: SelectionContext): Promise<string> {
    const token = crypto.randomToken(24);
    await getRedis().set(this.selectionKey(token), JSON.stringify(context), 'EX', SELECTION_TTL_SECONDS);
    return token;
  }

  private async takeSelection(token: string): Promise<SelectionContext | null> {
    const raw = await getRedis().getdel(this.selectionKey(token));
    return raw ? (JSON.parse(raw) as SelectionContext) : null;
  }

  private async peekSelection(token: string): Promise<SelectionContext | null> {
    const raw = await getRedis().get(this.selectionKey(token));
    return raw ? (JSON.parse(raw) as SelectionContext) : null;
  }

  providersStatus() {
    return PROVIDERS.map((provider) => ({
      provider,
      label: PROVIDER_LABELS[provider],
      configured: this.adapter(provider).isConfigured(),
    }));
  }

  async start(auth: AuthContext, providerParam: string, clientId?: string, returnPath?: string) {
    const provider = OauthService.providerFromParam(providerParam);
    if (clientId) {
      const client = await prisma.client.findFirst({ where: { id: clientId, workspaceId: auth.workspace.id } });
      if (!client) throw new NotFoundError('Client not found.');
      assertClientAccess(auth, clientId);
    }
    const adapter = this.requireAdapter(provider);

    const state = crypto.randomToken(32);
    const verifier = this.supportsPkce(provider) ? crypto.pkceVerifier() : undefined;
    const challenge = verifier ? await pkceChallenge(verifier) : undefined;
    const verifierEnc = verifier ? crypto.encrypt(verifier) : undefined;
    const safeReturn = returnPath && returnPath.startsWith('/') && !returnPath.startsWith('//') ? returnPath.slice(0, 300) : null;

    await prisma.oauthState.create({
      data: {
        stateHash: crypto.hashToken(state),
        provider,
        workspaceId: auth.workspace.id,
        clientId: clientId ?? null,
        initiatorUserId: auth.user.id,
        codeVerifierEnc: verifierEnc?.ciphertext,
        codeVerifierIv: verifierEnc?.iv,
        codeVerifierTag: verifierEnc?.tag,
        returnPath: safeReturn,
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      },
    });
    return { authorizationUrl: adapter.getAuthorizationUrl({ state, codeChallenge: challenge, forceConsent: provider === 'YOUTUBE' }) };
  }

  async handleCallback(providerParam: string, query: Record<string, string | undefined>): Promise<string> {
    const env = getEnv();
    const provider = OauthService.providerFromParam(providerParam);
    const fail = (message: string) =>
      `${env.APP_BASE_URL}/connect/select?provider=${provider.toLowerCase()}&error=${encodeURIComponent(message)}`;

    if (query.error) return fail(query.error_description || query.error);
    const { state, code } = query;
    if (!state || !code) return fail('The provider did not return an authorization code.');

    const record = await prisma.oauthState.findUnique({ where: { stateHash: crypto.hashToken(state) } });
    if (!record || record.provider !== provider) return fail('This authorization request is invalid.');
    if (record.consumedAt) return fail('This authorization request was already used. Start again.');
    if (record.expiresAt < new Date()) return fail('This authorization request expired. Start again.');

    const consumed = await prisma.oauthState.updateMany({ where: { id: record.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (consumed.count !== 1) return fail('This authorization request was already used. Start again.');

    let adapter: ProviderAdapter;
    try {
      adapter = this.requireAdapter(provider);
    } catch {
      return fail(`${PROVIDER_LABELS[provider]} is not configured.`);
    }

    try {
      const verifier =
        record.codeVerifierEnc && record.codeVerifierIv && record.codeVerifierTag
          ? crypto.decrypt({
              ciphertext: record.codeVerifierEnc,
              iv: record.codeVerifierIv,
              tag: record.codeVerifierTag,
              keyVersion: crypto.currentKeyVersion,
            })
          : undefined;
      const tokens = await adapter.exchangeCode(code, verifier);
      const accounts = await adapter.discoverAccounts(tokens);
      if (!accounts.length) return fail(`No eligible ${PROVIDER_LABELS[provider]} accounts were found for that login.`);
      const selectionToken = await this.storeSelection({
        workspaceId: record.workspaceId,
        clientId: record.clientId ?? '',
        provider,
        initiatorUserId: record.initiatorUserId,
        connectionRequestId: record.connectionRequestId ?? undefined,
        tokens: crypto.encrypt(JSON.stringify(tokens)),
        accounts,
        createdAt: new Date().toISOString(),
      });
      const base = record.connectionRequestId ? `${env.APP_BASE_URL}/connect/client` : `${env.APP_BASE_URL}/connect/select`;
      return `${base}?selection=${encodeURIComponent(selectionToken)}&provider=${provider.toLowerCase()}`;
    } catch (err) {
      console.warn(`OAuth callback failed for ${provider}: ${(err as Error).message}`);
      return fail((err as Error).message);
    }
  }

  private async completeSelection(context: SelectionContext, externalIds: string[], actorUserId: string) {
    const adapter = this.requireAdapter(context.provider);
    const tokens = JSON.parse(crypto.decrypt(context.tokens)) as OAuthTokens;
    if (tokens.expiresAt) tokens.expiresAt = new Date(tokens.expiresAt);

    const client = await prisma.client.findFirst({ where: { id: context.clientId, workspaceId: context.workspaceId } });
    if (!client) throw new NotFoundError('Client not found.');

    const results = [];
    for (const externalId of externalIds) {
      const discovered = context.accounts.find((a) => a.externalAccountId === externalId);
      if (!discovered) throw new BadRequestError('Selected account was not returned by the provider. Start again.');

      const accountTokens = adapter.resolveAccountTokens ? await adapter.resolveAccountTokens(tokens, discovered) : tokens;
      const validation = await adapter.validate(accountTokens, externalId);
      if (!validation.ok) {
        throw new BadRequestError(validation.detail || `The provider rejected this ${PROVIDER_LABELS[context.provider]} account.`);
      }

      const existing = await prisma.socialAccount.findUnique({
        where: {
          clientId_provider_externalAccountId: {
            clientId: context.clientId,
            provider: context.provider,
            externalAccountId: externalId,
          },
        },
        include: { credential: true },
      });
      if (!existing && context.provider !== 'YOUTUBE') {
        const active = await prisma.socialAccount.count({
          where: { clientId: context.clientId, provider: context.provider, status: { not: 'REVOKED' } },
        });
        if (active > 0) {
          throw new ConflictError(
            `This client already has a ${PROVIDER_LABELS[context.provider]} account connected. Disconnect it first.`,
          );
        }
      }

      const access = crypto.encrypt(accountTokens.accessToken);
      let refresh = accountTokens.refreshToken ? crypto.encrypt(accountTokens.refreshToken) : null;

      // Google (and some other providers) omit refresh_token on re-auth when an
      // existing grant remains valid. Keep + re-encrypt the old refresh token
      // under the current key instead of replacing it with NULL. A shared
      // keyVersion applies to both access + refresh fields in this schema.
      const existingRefresh = existing?.credential;
      if (
        !refresh &&
        existingRefresh?.refreshTokenEnc &&
        existingRefresh.refreshTokenIv &&
        existingRefresh.refreshTokenTag
      ) {
        const preserved = crypto.decrypt({
          ciphertext: existingRefresh.refreshTokenEnc,
          iv: existingRefresh.refreshTokenIv,
          tag: existingRefresh.refreshTokenTag,
          keyVersion: existingRefresh.keyVersion,
        });
        refresh = crypto.encrypt(preserved);
      }

      const account = await prisma.socialAccount.upsert({
        where: {
          clientId_provider_externalAccountId: {
            clientId: context.clientId,
            provider: context.provider,
            externalAccountId: externalId,
          },
        },
        create: {
          workspaceId: context.workspaceId,
          clientId: context.clientId,
          provider: context.provider,
          externalAccountId: externalId,
          accountName: discovered.name,
          accountType: discovered.type,
          avatarUrl: discovered.avatarUrl,
          status: 'CONNECTED',
          connectedById: actorUserId,
          lastVerifiedAt: new Date(),
          tokenExpiresAt: accountTokens.expiresAt ?? null,
        },
        update: {
          accountName: discovered.name,
          accountType: discovered.type,
          avatarUrl: discovered.avatarUrl,
          status: 'CONNECTED',
          connectedById: actorUserId,
          lastVerifiedAt: new Date(),
          tokenExpiresAt: accountTokens.expiresAt ?? null,
        },
      });

      await prisma.oauthCredential.upsert({
        where: { socialAccountId: account.id },
        create: {
          socialAccountId: account.id,
          provider: context.provider,
          accessTokenEnc: access.ciphertext,
          accessTokenIv: access.iv,
          accessTokenTag: access.tag,
          refreshTokenEnc: refresh?.ciphertext,
          refreshTokenIv: refresh?.iv,
          refreshTokenTag: refresh?.tag,
          keyVersion: access.keyVersion,
          scopes: accountTokens.scopes,
          expiresAt: accountTokens.expiresAt ?? null,
          lastRefreshedAt: new Date(),
        },
        update: {
          accessTokenEnc: access.ciphertext,
          accessTokenIv: access.iv,
          accessTokenTag: access.tag,
          refreshTokenEnc: refresh?.ciphertext,
          refreshTokenIv: refresh?.iv,
          refreshTokenTag: refresh?.tag,
          keyVersion: access.keyVersion,
          scopes: accountTokens.scopes,
          expiresAt: accountTokens.expiresAt ?? null,
          revokedAt: null,
          lastRefreshedAt: new Date(),
        },
      });

      await audit.record({
        workspaceId: context.workspaceId,
        actorUserId,
        action: 'social_account.connect',
        objectType: 'SocialAccount',
        objectId: account.id,
        metadata: { provider: context.provider, accountName: discovered.name },
      });

      results.push({
        id: account.id,
        provider: account.provider,
        accountName: account.accountName,
        accountType: account.accountType,
        status: account.status,
      });
    }
    return results;
  }

  async selectAccounts(auth: AuthContext, selectionToken: string, externalIds: string[]) {
    const context = await this.takeSelection(selectionToken);
    if (!context) throw new BadRequestError('This selection expired. Start the connection again.');
    assertClientAccess(auth, context.clientId);
    if (context.connectionRequestId) throw new ForbiddenError('Use the client connection link for this authorization.');
    if (context.workspaceId !== auth.workspace.id) throw new NotFoundError('Client not found.');
    return this.completeSelection(context, externalIds, auth.user.id);
  }

  async selectionInfo(token: string) {
    const context = await this.peekSelection(token);
    if (!context) throw new BadRequestError('This selection expired. Start the connection again.');
    const client = await prisma.client.findUnique({ where: { id: context.clientId } });
    return {
      provider: context.provider,
      clientId: context.clientId,
      clientName: client?.name ?? 'Client',
      connectionRequest: Boolean(context.connectionRequestId),
      accounts: context.accounts.map((a) => ({
        externalAccountId: a.externalAccountId,
        name: a.name,
        type: a.type,
        avatarUrl: a.avatarUrl ?? null,
      })),
    };
  }

  async selectForConnectionSelection(token: string, externalIds: string[]) {
    const context = await this.takeSelection(token);
    if (!context) throw new BadRequestError('This selection expired. Start the connection again.');
    if (!context.connectionRequestId) throw new ForbiddenError('Sign in to connect this account.');
    const request = await prisma.connectionRequest.findUnique({ where: { id: context.connectionRequestId } });
    if (!request || request.status !== 'PENDING' || request.revokedAt || request.expiresAt < new Date()) {
      throw new NotFoundError('This connection link is invalid or has expired.');
    }
    const results = await this.completeSelection(context, externalIds, request.createdById);
    await prisma.connectionRequest.update({ where: { id: request.id }, data: { status: 'REDEEMED', redeemedAt: new Date() } });
    return results;
  }

  // -------------------------------------------------------------------------
  // Client connection links
  // -------------------------------------------------------------------------

  async createConnectionRequest(auth: AuthContext, clientId: string, providerParam: string) {
    const provider = OauthService.providerFromParam(providerParam);
    const client = await prisma.client.findFirst({ where: { id: clientId, workspaceId: auth.workspace.id } });
    if (!client) throw new NotFoundError('Client not found.');
    assertClientAccess(auth, clientId);
    this.requireAdapter(provider);

    const raw = crypto.randomToken(32);
    const request = await prisma.connectionRequest.create({
      data: {
        workspaceId: auth.workspace.id,
        clientId,
        provider,
        tokenHash: crypto.hashToken(raw),
        createdById: auth.user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      },
    });
    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: 'connection_request.create',
      objectType: 'ConnectionRequest',
      objectId: request.id,
      metadata: { provider },
    });
    return {
      id: request.id,
      provider,
      expiresAt: request.expiresAt.toISOString(),
      url: `${getEnv().APP_BASE_URL}/connect/${raw}`,
    };
  }

  async listConnectionRequests(auth: AuthContext) {
    const ids = auth.membership.role === 'ADMIN' ? null : auth.clientIds;
    const rows = await prisma.connectionRequest.findMany({
      where: { workspaceId: auth.workspace.id, ...(ids ? { clientId: { in: ids } } : {}), status: 'PENDING' },
      include: { client: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({
      id: r.id,
      clientId: r.clientId,
      clientName: r.client.name,
      provider: r.provider,
      status: r.status,
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async revokeConnectionRequest(auth: AuthContext, id: string) {
    const request = await prisma.connectionRequest.findFirst({ where: { id, workspaceId: auth.workspace.id } });
    if (!request) throw new NotFoundError('Connection request not found.');
    assertClientAccess(auth, request.clientId);
    await prisma.connectionRequest.updateMany({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date() } });
    return { ok: true };
  }

  async connectionRequestInfo(rawToken: string) {
    const request = await this.findValidRequest(rawToken);
    const [client, workspace] = await Promise.all([
      prisma.client.findUnique({ where: { id: request.clientId } }),
      prisma.workspace.findUnique({ where: { id: request.workspaceId } }),
    ]);
    return {
      clientName: client?.name ?? 'Client',
      workspaceName: workspace?.name ?? 'Agency',
      provider: request.provider,
      providerLabel: PROVIDER_LABELS[request.provider],
      expiresAt: request.expiresAt.toISOString(),
    };
  }

  private async findValidRequest(rawToken: string) {
    const request = await prisma.connectionRequest.findUnique({ where: { tokenHash: crypto.hashToken(rawToken) } });
    if (!request || request.status !== 'PENDING' || request.revokedAt || request.expiresAt < new Date()) {
      throw new NotFoundError('This connection link is invalid or has expired.');
    }
    return request;
  }

  async startConnectionRequest(rawToken: string, ip: string) {
    await rateLimit.consume(`connreq:start:${ip}`, 20, 900);
    const request = await this.findValidRequest(rawToken);
    const adapter = this.requireAdapter(request.provider);

    const state = crypto.randomToken(32);
    const verifier = this.supportsPkce(request.provider) ? crypto.pkceVerifier() : undefined;
    const challenge = verifier ? await pkceChallenge(verifier) : undefined;
    const verifierEnc = verifier ? crypto.encrypt(verifier) : undefined;

    await prisma.oauthState.create({
      data: {
        stateHash: crypto.hashToken(state),
        provider: request.provider,
        workspaceId: request.workspaceId,
        clientId: request.clientId,
        initiatorUserId: request.createdById,
        connectionRequestId: request.id,
        codeVerifierEnc: verifierEnc?.ciphertext,
        codeVerifierIv: verifierEnc?.iv,
        codeVerifierTag: verifierEnc?.tag,
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      },
    });
    return { authorizationUrl: adapter.getAuthorizationUrl({ state, codeChallenge: challenge, forceConsent: request.provider === 'YOUTUBE' }) };
  }

  async selectForConnectionRequest(rawToken: string, selectionToken: string, externalIds: string[]) {
    const request = await this.findValidRequest(rawToken);
    const context = await this.takeSelection(selectionToken);
    if (!context) throw new BadRequestError('This selection expired. Start the connection again.');
    if (context.connectionRequestId !== request.id) throw new ForbiddenError('Selection does not match this connection link.');
    const results = await this.completeSelection(context, externalIds, request.createdById);
    await prisma.connectionRequest.update({ where: { id: request.id }, data: { status: 'REDEEMED', redeemedAt: new Date() } });
    return results;
  }

  // -------------------------------------------------------------------------
  // Account management
  // -------------------------------------------------------------------------

  private async accountForUser(auth: AuthContext, accountId: string) {
    const account = await prisma.socialAccount.findFirst({
      where: { id: accountId, workspaceId: auth.workspace.id },
      include: { credential: true, client: true },
    });
    if (!account) throw new NotFoundError('Account not found.');
    assertClientAccess(auth, account.clientId);
    return account;
  }

  async reconnect(auth: AuthContext, accountId: string) {
    const account = await this.accountForUser(auth, accountId);
    return this.start(auth, account.provider.toLowerCase(), account.clientId, `/clients/${account.clientId}`);
  }

  async disconnect(auth: AuthContext, accountId: string) {
    const account = await this.accountForUser(auth, accountId);
    if (account.credential) {
      try {
        const credential = account.credential;
        const accessToken = crypto.decrypt({
          ciphertext: credential.accessTokenEnc,
          iv: credential.accessTokenIv,
          tag: credential.accessTokenTag,
          keyVersion: credential.keyVersion,
        });
        const refreshToken =
          credential.refreshTokenEnc && credential.refreshTokenIv && credential.refreshTokenTag
            ? crypto.decrypt({
                ciphertext: credential.refreshTokenEnc,
                iv: credential.refreshTokenIv,
                tag: credential.refreshTokenTag,
                keyVersion: credential.keyVersion,
              })
            : undefined;
        const adapter = this.adapter(account.provider);
        if (adapter.revoke) {
          await adapter.revoke({
            accessToken,
            refreshToken,
            scopes: credential.scopes,
          });
        }
      } catch (err) {
        console.warn(`Provider-side revocation failed for ${account.id}: ${(err as Error).message}`);
      }
    }
    await prisma.$transaction([
      prisma.oauthCredential.deleteMany({ where: { socialAccountId: account.id } }),
      prisma.socialAccount.update({ where: { id: account.id }, data: { status: 'REVOKED', tokenExpiresAt: null } }),
    ]);
    await audit.record({
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      action: 'social_account.disconnect',
      objectType: 'SocialAccount',
      objectId: account.id,
      metadata: { provider: account.provider },
    });
    return { ok: true, note: 'The account was disconnected locally. Existing posts on the social network were not deleted.' };
  }
}

export const oauthService = new OauthService();
