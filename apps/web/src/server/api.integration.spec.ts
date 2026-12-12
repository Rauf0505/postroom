import { createHash } from 'node:crypto';
import { prisma } from './prisma';
import { getRedis } from './redis';
import { POST as registerRoute } from '../../app/api/v1/auth/register/route';
import { POST as loginRoute } from '../../app/api/v1/auth/login/route';
import { GET as meRoute } from '../../app/api/v1/auth/me/route';
import { GET as clientsGet, POST as clientsPost } from '../../app/api/v1/clients/route';
import { GET as clientGet, PATCH as clientPatch } from '../../app/api/v1/clients/[id]/route';
import { GET as teamGet } from '../../app/api/v1/team/route';
import { PATCH as memberPatch } from '../../app/api/v1/team/members/[id]/route';
import { POST as oauthStart } from '../../app/api/v1/oauth/[provider]/start/route';
import { POST as postCreate, GET as postsGet } from '../../app/api/v1/posts/route';
import { GET as postGet } from '../../app/api/v1/posts/[id]/route';
import { POST as postAction } from '../../app/api/v1/posts/[id]/[action]/route';
import { POST as targetRetry } from '../../app/api/v1/targets/[id]/retry/route';
import { GET as invitePreview } from '../../app/api/v1/team/invitations/preview/route';
import { POST as inviteAccept } from '../../app/api/v1/team/invitations/accept/route';
import { POST as resetPassword } from '../../app/api/v1/auth/reset-password/route';
import { POST as verifyEmailRoute } from '../../app/api/v1/auth/verify-email/route';
import { POST as forgotPasswordRoute } from '../../app/api/v1/auth/forgot-password/route';

type Handler = (req: Request, ctx?: any) => Promise<Response>;

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const PASSWORD = 'Password12345';
const BASE = 'http://localhost:3100';

interface Agent {
  jar: Map<string, string>;
  csrf: () => string;
  call: (handler: Handler, path: string, init?: RequestInit, ctx?: any) => Promise<{ status: number; body: any }>;
}

function agent(): Agent {
  const jar = new Map<string, string>();
  return {
    jar,
    csrf: () => jar.get('pr_csrf') ?? '',
    async call(handler, path, init = {}, ctx) {
      const headers = new Headers(init.headers);
      const cookie = Array.from(jar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      if (cookie) headers.set('cookie', cookie);
      const req = new Request(`${BASE}${path}`, { ...init, headers });
      const res = await handler(req, ctx);
      for (const set of res.headers.getSetCookie()) {
        const [pair] = set.split(';');
        const idx = pair.indexOf('=');
        const name = pair.slice(0, idx);
        const value = pair.slice(idx + 1);
        if (!value || /max-age=0/i.test(set)) jar.delete(name);
        else jar.set(name, value);
      }
      const text = await res.text();
      let body: any = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text;
      }
      return { status: res.status, body };
    },
  };
}

const jsonInit = (a: Agent, method: string, body?: unknown, extra: Record<string, string> = {}): RequestInit => ({
  method,
  headers: {
    'content-type': 'application/json',
    'x-csrf-token': a.csrf(),
    ...extra,
  },
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});

describe('Postroom API on Next.js route handlers (integration)', () => {
  beforeAll(async () => {
    await getRedis().flushdb();
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE "AuditLog","Notification","PostMetric","PublishAttempt","PostTarget","PostMedia","Post",
      "MediaAsset","OauthCredential","SocialAccount","ConnectionRequest","OauthState","Invitation",
      "ClientMember","WorkspaceMember","Session","EmailVerificationToken","PasswordResetToken","OneTimeCode",
      "Client","Workspace","User","OutboxEvent","AccountMetric" CASCADE
    `);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    getRedis().disconnect();
  });

  async function register(suffix: string) {
    const a = agent();
    const res = await a.call(registerRoute, '/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: `User ${suffix}`, email: `${suffix}@example.com`, password: PASSWORD, workspaceName: `Agency ${suffix}` }),
    });
    expect(res.status).toBe(201);
    return { agent: a, workspaceId: res.body.workspace.id as string, userId: res.body.user.id as string };
  }

  it('registers users, sets cookies and rejects a write without CSRF', async () => {
    const a = await register('alice');
    expect(a.agent.jar.get('pr_session')).toBeTruthy();
    expect(a.agent.csrf()).toBeTruthy();

    const noCsrf = await a.agent.call(clientsPost, '/api/v1/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'No CSRF' }),
    });
    expect(noCsrf.status).toBe(403);

    const me = await a.agent.call(meRoute, '/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('alice@example.com');
    expect(me.body.workspace.role).toBe('ADMIN');
  });

  it('enforces tenant isolation on clients', async () => {
    const a = await register('tenant-a');
    const b = await register('tenant-b');
    const created = await a.agent.call(clientsPost, '/api/v1/clients', jsonInit(a.agent, 'POST', { name: 'Noor Bakers', timezone: 'Asia/Karachi' }));
    expect(created.status).toBe(201);
    expect(created.body.name).toBe('Noor Bakers');

    const ctx = { params: Promise.resolve({ id: created.body.id }) };
    expect((await b.agent.call(clientGet, `/api/v1/clients/${created.body.id}`, undefined, ctx)).status).toBe(404);
    const hijack = await b.agent.call(clientPatch, `/api/v1/clients/${created.body.id}`, jsonInit(b.agent, 'PATCH', { name: 'Hijack' }), ctx);
    expect(hijack.status).toBe(404);
  });

  it('enforces role permissions, client assignment and last-admin protection', async () => {
    const a = await register('rbac-admin');
    const c = await register('rbac-editor');
    const client = await a.agent.call(clientsPost, '/api/v1/clients', jsonInit(a.agent, 'POST', { name: 'FitLab Gym', timezone: 'Asia/Karachi' }));
    expect(client.status).toBe(201);

    const editorUser = await prisma.user.findUniqueOrThrow({ where: { email: 'rbac-editor@example.com' } });
    const member = await prisma.workspaceMember.create({
      data: { workspaceId: a.workspaceId, userId: editorUser.id, role: 'EDITOR' },
    });
    const wsHeader = { 'x-workspace-id': a.workspaceId };

    const forbidden = await c.agent.call(clientsPost, '/api/v1/clients', jsonInit(c.agent, 'POST', { name: 'Sneaky', timezone: 'Asia/Karachi' }, wsHeader));
    expect(forbidden.status).toBe(403);

    const oauthBlocked = await c.agent.call(
      oauthStart,
      '/api/v1/oauth/instagram/start',
      jsonInit(c.agent, 'POST', {}, wsHeader),
      { params: Promise.resolve({ provider: 'instagram' }) },
    );
    expect(oauthBlocked.status).toBe(403);

    const list = await c.agent.call(clientsGet, '/api/v1/clients', { headers: wsHeader });
    expect(list.body).toEqual([]);
    const ctx = { params: Promise.resolve({ id: client.body.id }) };
    expect((await c.agent.call(clientGet, `/api/v1/clients/${client.body.id}`, { headers: wsHeader }, ctx)).status).toBe(404);

    const assign = await a.agent.call(memberPatch, `/api/v1/team/members/${member.id}`, jsonInit(a.agent, 'PATCH', { clientIds: [client.body.id] }), {
      params: Promise.resolve({ id: member.id }),
    });
    expect(assign.status).toBe(200);
    const after = await c.agent.call(clientGet, `/api/v1/clients/${client.body.id}`, { headers: wsHeader }, ctx);
    expect(after.status).toBe(200);

    const team = await a.agent.call(teamGet, '/api/v1/team');
    const self = team.body.find((m: any) => m.isSelf);
    const demote = await a.agent.call(memberPatch, `/api/v1/team/members/${self.id}`, jsonInit(a.agent, 'PATCH', { role: 'EDITOR' }), {
      params: Promise.resolve({ id: self.id }),
    });
    expect(demote.status).toBe(409);
  });

  it('creates, schedules, cancels and retries posts with per-target state', async () => {
    const a = await register('posts-admin');
    const b = await register('posts-other');
    const client = await a.agent.call(clientsPost, '/api/v1/clients', jsonInit(a.agent, 'POST', { name: 'Zaiqa Foods', timezone: 'Asia/Karachi' }));
    expect(client.status).toBe(201);

    const account = await prisma.socialAccount.create({
      data: {
        workspaceId: a.workspaceId,
        clientId: client.body.id,
        provider: 'INSTAGRAM',
        externalAccountId: 'ig-1',
        accountName: '@zaiqa.foods',
        accountType: 'INSTAGRAM_BUSINESS',
        status: 'CONNECTED',
      },
    });
    const asset = await prisma.mediaAsset.create({
      data: {
        workspaceId: a.workspaceId,
        clientId: client.body.id,
        uploadedById: a.userId,
        storageKey: `test/${Date.now()}.jpg`,
        originalFilename: 'dish.jpg',
        mimeType: 'image/jpeg',
        kind: 'IMAGE',
        sizeBytes: 100n,
        status: 'UPLOADED',
      },
    });

    const when = new Date(Date.now() + 3600_000).toISOString();
    const post = await a.agent.call(
      postCreate,
      '/api/v1/posts',
      jsonInit(a.agent, 'POST', {
        clientId: client.body.id,
        type: 'PHOTO',
        caption: 'Friday biryani',
        scheduledAt: when,
        media: [{ mediaAssetId: asset.id, position: 0 }],
        targets: [{ socialAccountId: account.id, destination: 'FEED' }],
      }),
    );
    expect(post.status).toBe(201);
    expect(post.body.status).toBe('SCHEDULED');
    const targetId = post.body.targets[0].id;
    expect(await prisma.outboxEvent.count({ where: { aggregateId: targetId } })).toBe(1);

    const postCtx = { params: Promise.resolve({ id: post.body.id }) };
    expect((await b.agent.call(postGet, `/api/v1/posts/${post.body.id}`, undefined, postCtx)).status).toBe(404);
    const foreignRetry = await b.agent.call(targetRetry, `/api/v1/targets/${targetId}/retry`, jsonInit(b.agent, 'POST', {}), {
      params: Promise.resolve({ id: targetId }),
    });
    expect(foreignRetry.status).toBe(404);

    const cancel = await a.agent.call(postAction, `/api/v1/posts/${post.body.id}/cancel`, jsonInit(a.agent, 'POST'), {
      params: Promise.resolve({ id: post.body.id, action: 'cancel' }),
    });
    expect(cancel.status).toBe(201);
    expect(cancel.body.status).toBe('CANCELLED');
    expect((await prisma.postTarget.findUniqueOrThrow({ where: { id: targetId } })).status).toBe('CANCELLED');

    await prisma.postTarget.update({ where: { id: targetId }, data: { status: 'FAILED', lastErrorCategory: 'VALIDATION', lastError: 'bad media' } });
    const retry = await a.agent.call(targetRetry, `/api/v1/targets/${targetId}/retry`, jsonInit(a.agent, 'POST', {}), {
      params: Promise.resolve({ id: targetId }),
    });
    expect(retry.status).toBe(201);
    expect((await prisma.postTarget.findUniqueOrThrow({ where: { id: targetId } })).status).toBe('QUEUED');

    await prisma.postTarget.update({ where: { id: targetId }, data: { status: 'FAILED', lastErrorCategory: 'AUTH', lastError: 'expired' } });
    await prisma.socialAccount.update({ where: { id: account.id }, data: { status: 'EXPIRED' } });
    const ctx = { params: Promise.resolve({ id: targetId }) };
    expect((await a.agent.call(targetRetry, `/api/v1/targets/${targetId}/retry`, jsonInit(a.agent, 'POST', {}), ctx)).status).toBe(409);
    await prisma.socialAccount.update({ where: { id: account.id }, data: { status: 'CONNECTED' } });
    expect((await a.agent.call(targetRetry, `/api/v1/targets/${targetId}/retry`, jsonInit(a.agent, 'POST', {}), ctx)).status).toBe(409);
    const confirmed = await a.agent.call(targetRetry, `/api/v1/targets/${targetId}/retry`, jsonInit(a.agent, 'POST', { confirmAfterReconnect: true }), ctx);
    expect(confirmed.status).toBe(201);

    const second = await prisma.postTarget.create({
      data: {
        postId: post.body.id,
        socialAccountId: account.id,
        provider: 'FACEBOOK',
        destination: 'STORY',
        status: 'PUBLISHED',
        contentRevision: 1,
        publishedAt: new Date(),
      },
    });
    await prisma.postTarget.update({ where: { id: targetId }, data: { status: 'FAILED' } });
    const detail = await a.agent.call(postGet, `/api/v1/posts/${post.body.id}`, undefined, postCtx);
    expect(detail.status).toBe(200);
    expect(detail.body.targets.find((t: any) => t.id === second.id).status).toBe('PUBLISHED');
  });

  it('accepts invitations with role and client access, then signs in', async () => {
    const a = await register('invite-admin');
    const client = await a.agent.call(clientsPost, '/api/v1/clients', jsonInit(a.agent, 'POST', { name: 'Bright Smile', timezone: 'Asia/Karachi' }));
    expect(client.status).toBe(201);
    const token = 'invite-token-for-tests-1234567890';
    await prisma.invitation.create({
      data: {
        workspaceId: a.workspaceId,
        email: 'invitee@example.com',
        role: 'MANAGER',
        clientIds: [client.body.id],
        tokenHash: sha(token),
        invitedById: a.userId,
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });

    const preview = await agent().call(invitePreview, `/api/v1/team/invitations/preview?token=${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.workspaceName).toBe('Agency invite-admin');
    expect(preview.body.hasAccount).toBe(false);

    const invitee = agent();
    const accepted = await invitee.call(inviteAccept, '/api/v1/team/invitations/accept', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, name: 'Invitee', password: PASSWORD }),
    });
    expect(accepted.status).toBe(201);
    const me = await invitee.call(meRoute, '/api/v1/auth/me', { headers: { 'x-workspace-id': a.workspaceId } });
    expect(me.status).toBe(200);
    expect(me.body.workspace.role).toBe('MANAGER');
  });

  it('resets a password and revokes all sessions', async () => {
    const a = await register('reset-user');
    const token = 'reset-token-for-tests-1234567890';
    await prisma.passwordResetToken.create({
      data: { userId: a.userId, tokenHash: sha(token), expiresAt: new Date(Date.now() + 3600_000) },
    });
    const res = await agent().call(resetPassword, '/api/v1/auth/reset-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, password: 'NewPassword12345' }),
    });
    expect(res.status).toBe(200);
    expect((await a.agent.call(meRoute, '/api/v1/auth/me')).status).toBe(401);

    const login = await agent().call(loginRoute, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'reset-user@example.com', password: 'NewPassword12345' }),
    });
    expect(login.status).toBe(200);
  });

  it('verifies an email with a one-time code, counts attempts and blocks reuse', async () => {
    const a = await register('otp-verify');
    const code = '123456';
    await prisma.oneTimeCode.create({
      data: { userId: a.userId, purpose: 'EMAIL_VERIFICATION', codeHash: sha(code), expiresAt: new Date(Date.now() + 600_000) },
    });

    const call = (value: string) =>
      agent().call(verifyEmailRoute, '/api/v1/auth/verify-email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'otp-verify@example.com', code: value }),
      });

    expect((await call('000000')).status).toBe(400);
    const record = await prisma.oneTimeCode.findFirstOrThrow({ where: { userId: a.userId, purpose: 'EMAIL_VERIFICATION' } });
    expect(record.attempts).toBe(1);

    expect((await call(code)).status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'otp-verify@example.com' } });
    expect(user.emailVerifiedAt).toBeTruthy();

    expect((await call(code)).status).toBe(400);
  });

  it('rejects expired codes', async () => {
    const a = await register('otp-expired');
    await prisma.oneTimeCode.create({
      data: { userId: a.userId, purpose: 'EMAIL_VERIFICATION', codeHash: sha('111111'), expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await agent().call(verifyEmailRoute, '/api/v1/auth/verify-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'otp-expired@example.com', code: '111111' }),
    });
    expect(res.status).toBe(400);
  });

  it('resets a password with a one-time code and revokes sessions', async () => {
    const a = await register('otp-reset');
    await prisma.oneTimeCode.create({
      data: { userId: a.userId, purpose: 'PASSWORD_RESET', codeHash: sha('654321'), expiresAt: new Date(Date.now() + 600_000) },
    });
    const res = await agent().call(resetPassword, '/api/v1/auth/reset-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'otp-reset@example.com', code: '654321', password: 'NewPassword12345' }),
    });
    expect(res.status).toBe(200);
    expect((await a.agent.call(meRoute, '/api/v1/auth/me')).status).toBe(401);

    const login = await agent().call(loginRoute, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'otp-reset@example.com', password: 'NewPassword12345' }),
    });
    expect(login.status).toBe(200);
  });

  it('tells the UI whether an email is registered on forgot-password', async () => {
    const unknown = await agent().call(forgotPasswordRoute, '/api/v1/auth/forgot-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com' }),
    });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ ok: true, registered: false });

    await register('forgot-known');
    const known = await agent().call(forgotPasswordRoute, '/api/v1/auth/forgot-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'forgot-known@example.com' }),
    });
    expect(known.status).toBe(200);
    expect(known.body).toEqual({ ok: true, registered: true });
  });
});
