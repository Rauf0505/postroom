/**
 * Demo seed. Creates a clearly labeled sample workspace. Never run against
 * production data: the workspace is deleted and recreated on every run.
 *
 * Demo logins (password: DemoPassword123):
 *   admin@demo.postroom.local   (Admin)
 *   manager@demo.postroom.local (Manager)
 *   editor@demo.postroom.local  (Editor)
 */
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const DEMO_PASSWORD = 'DemoPassword123';
const DEMO_SLUG = 'demo-agency';

function encryptToken(plain: string) {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) return null;
  const version = Number(process.env.TOKEN_ENCRYPTION_KEY_VERSION ?? 1);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return {
    ciphertext: ct.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    keyVersion: version,
  };
}

const PROVIDERS = [
  { provider: 'FACEBOOK' as const, name: 'page', type: 'PAGE' },
  { provider: 'INSTAGRAM' as const, name: 'ig', type: 'INSTAGRAM_BUSINESS' },
  { provider: 'TIKTOK' as const, name: 'tiktok', type: 'CREATOR' },
  { provider: 'YOUTUBE' as const, name: 'channel', type: 'CHANNEL' },
];

async function main() {
  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });

  await prisma.workspace.deleteMany({ where: { slug: DEMO_SLUG } });

  const people = [
    { name: 'Ayesha Khan', email: 'admin@demo.postroom.local', role: 'ADMIN' as const },
    { name: 'Sara Malik', email: 'manager@demo.postroom.local', role: 'MANAGER' as const },
    { name: 'Bilal Ahmed', email: 'editor@demo.postroom.local', role: 'EDITOR' as const },
  ];
  const users = [];
  for (const p of people) {
    users.push(
      await prisma.user.upsert({
        where: { email: p.email },
        update: { name: p.name, passwordHash },
        create: { name: p.name, email: p.email, passwordHash, emailVerifiedAt: new Date() },
      }),
    );
  }

  const workspace = await prisma.workspace.create({
    data: { name: 'Postroom Demo Agency (sample data)', slug: DEMO_SLUG, timezone: 'Asia/Karachi' },
  });

  const members = [];
  for (let i = 0; i < people.length; i++) {
    members.push(
      await prisma.workspaceMember.create({
        data: { workspaceId: workspace.id, userId: users[i].id, role: people[i].role },
      }),
    );
  }

  const clientNames = ['Noor Bakers', 'Zaiqa Foods', 'Bright Smile Dental', 'FitLab Gym'];
  const clients = [];
  for (let i = 0; i < clientNames.length; i++) {
    const client = await prisma.client.create({
      data: {
        workspaceId: workspace.id,
        name: clientNames[i],
        timezone: 'Asia/Karachi',
        hue: (i * 47 + 20) % 360,
      },
    });
    clients.push(client);
    // Demo team access: manager gets the first two clients, editor the last two.
    const member = i < 2 ? members[1] : members[2];
    await prisma.clientMember.create({ data: { clientId: client.id, workspaceMemberId: member.id } });
  }

  const accounts = [];
  for (const client of clients) {
    for (const p of PROVIDERS.slice(0, client.name === 'Bright Smile Dental' ? 2 : 3)) {
      const account = await prisma.socialAccount.create({
        data: {
          workspaceId: workspace.id,
          clientId: client.id,
          provider: p.provider,
          externalAccountId: `demo-${p.provider.toLowerCase()}-${client.id}`,
          accountName: `${client.name} ${p.name}`,
          accountType: p.type,
          status: 'CONNECTED',
          lastVerifiedAt: new Date(),
          tokenExpiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000),
        },
      });
      const token = encryptToken(`demo-token-${account.id}`);
      if (token) {
        await prisma.oauthCredential.create({
          data: {
            socialAccountId: account.id,
            provider: p.provider,
            accessTokenEnc: token.ciphertext,
            accessTokenIv: token.iv,
            accessTokenTag: token.tag,
            keyVersion: token.keyVersion,
            scopes: ['demo'],
            expiresAt: new Date(Date.now() + 60 * 24 * 3600 * 1000),
          },
        });
      }
      accounts.push(account);

      // Clearly labeled sample analytics with a stable pseudo-random shape.
      const seed = createHash('sha256').update(account.id).digest().readUInt32BE(0);
      const followers = 1800 + (seed % 22000);
      await prisma.accountMetric.create({
        data: {
          socialAccountId: account.id,
          metricName: 'followers',
          value: BigInt(followers),
          periodStart: new Date(Date.now() - 14 * 24 * 3600 * 1000),
          periodEnd: new Date(),
          measuredAt: new Date(),
          source: 'demo_seed',
        },
      });
      for (let d = 13; d >= 0; d--) {
        const end = new Date(Date.now() - d * 24 * 3600 * 1000);
        const start = new Date(end.getTime() - 24 * 3600 * 1000);
        const reach = 120 + ((seed + d * 37) % 900);
        await prisma.accountMetric.createMany({
          data: [
            {
              socialAccountId: account.id,
              metricName: 'reach_unique',
              value: BigInt(reach),
              periodStart: start,
              periodEnd: end,
              measuredAt: new Date(),
              source: 'demo_seed',
            },
            {
              socialAccountId: account.id,
              metricName: 'impressions',
              value: BigInt(reach + 80),
              periodStart: start,
              periodEnd: end,
              measuredAt: new Date(),
              source: 'demo_seed',
            },
          ],
        });
      }
    }
  }

  const admin = users[0];
  const now = Date.now();
  const captions = [
    'Weekend special: zafrani doodh cake, ab sirf 1,450 mein. DM ya WhatsApp par order karein.',
    '12-week transformation: Hamza ne 14 kg kam kiye. Swipe karke dekhein.',
    'Free dental check-up camp, Saturday 10am se 2pm. Seats limited.',
    'Friday biryani, dum ke saath. Kitchen se seedha aap tak.',
    'Winter drop is live. Hoodies, shawls aur layered basics.',
    'Behind the counter: how our cinnamon rolls are made.',
  ];
  const statuses = ['PUBLISHED', 'PUBLISHED', 'PUBLISHED', 'FAILED', 'SCHEDULED', 'DRAFT'] as const;
  for (let i = 0; i < captions.length; i++) {
    const client = clients[i % clients.length];
    const clientAccounts = accounts.filter((a) => a.clientId === client.id).slice(0, 2);
    const status = statuses[i];
    const scheduledAt = status === 'DRAFT' ? null : new Date(now + (i - 3) * 6 * 3600 * 1000);
    const post = await prisma.post.create({
      data: {
        workspaceId: workspace.id,
        clientId: client.id,
        authorId: admin.id,
        type: i % 2 ? 'PHOTO' : 'VIDEO',
        caption: captions[i],
        status,
        scheduledAt,
        timezone: 'Asia/Karachi',
        publishedAt: status === 'PUBLISHED' ? scheduledAt : null,
      },
    });
    for (const account of clientAccounts) {
      await prisma.postTarget.create({
        data: {
          postId: post.id,
          socialAccountId: account.id,
          provider: account.provider,
          destination: 'FEED',
          status:
            status === 'PUBLISHED'
              ? 'PUBLISHED'
              : status === 'FAILED'
                ? 'FAILED'
                : status === 'DRAFT'
                  ? 'QUEUED'
                  : 'QUEUED',
          contentRevision: 1,
          providerPostId: status === 'PUBLISHED' ? `demo-post-${post.id}-${account.id}` : null,
          publishedAt: status === 'PUBLISHED' ? scheduledAt : null,
          lastError: status === 'FAILED' ? 'Demo failure: the account login expired.' : null,
          lastErrorCategory: status === 'FAILED' ? 'AUTH' : null,
          nextAttemptAt: status === 'SCHEDULED' ? scheduledAt : null,
        },
      });
    }
  }

  await prisma.notification.createMany({
    data: [
      {
        workspaceId: workspace.id,
        type: 'PUBLISH_FAILED',
        title: 'Post failed on Instagram',
        body: 'Demo failure: the account login expired. Reconnect it and retry.',
      },
      {
        workspaceId: workspace.id,
        type: 'SYSTEM',
        title: 'Demo workspace',
        body: 'This workspace is seeded sample data. Analytics sources are labeled demo_seed.',
      },
    ],
  });

  console.log(`Seed complete.
Workspace: ${workspace.name}
Logins (password ${DEMO_PASSWORD}):
  admin@demo.postroom.local (Admin)
  manager@demo.postroom.local (Manager)
  editor@demo.postroom.local (Editor)`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
