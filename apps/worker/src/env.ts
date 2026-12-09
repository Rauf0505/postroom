import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

function loadEnv(): void {
  let dir = process.cwd();
  for (let i = 0; i < 4; i++) {
    const candidate = resolve(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

loadEnv();

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  TOKEN_ENCRYPTION_KEY: z.string().min(1),
  TOKEN_ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
  TOKEN_ENCRYPTION_KEY_PREVIOUS: z.string().optional(),
  TOKEN_ENCRYPTION_KEY_PREVIOUS_VERSION: z.coerce.number().optional(),

  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('postroom'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.string().default('true'),

  PUBLISHING_TEST_ADAPTER: z.string().default('0'),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(4),
  OUTBOX_POLL_MS: z.coerce.number().int().positive().default(3000),
  RECONCILER_INTERVAL_MS: z.coerce.number().int().positive().default(60000),
  ANALYTICS_INTERVAL_MS: z.coerce.number().int().positive().default(6 * 3600 * 1000),
  WORKER_ID: z.string().optional(),

  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_REDIRECT_URI: z.string().optional(),
  INSTAGRAM_CLIENT_ID: z.string().optional(),
  INSTAGRAM_CLIENT_SECRET: z.string().optional(),
  INSTAGRAM_REDIRECT_URI: z.string().optional(),
  TIKTOK_CLIENT_KEY: z.string().optional(),
  TIKTOK_CLIENT_SECRET: z.string().optional(),
  TIKTOK_REDIRECT_URI: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),
  LINKEDIN_CLIENT_ID: z.string().optional(),
  LINKEDIN_CLIENT_SECRET: z.string().optional(),
  LINKEDIN_REDIRECT_URI: z.string().optional(),
  LINKEDIN_API_VERSION: z.string().optional(),
  FACEBOOK_API_VERSION: z.string().optional(),

  LOG_LEVEL: z.string().default('info'),
});

export type WorkerEnv = z.infer<typeof schema>;
let cached: WorkerEnv | null = null;

export function env(): WorkerEnv {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid worker environment:\n${parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')}`);
    }
    cached = parsed.data;
    if (cached.NODE_ENV === 'production' && cached.PUBLISHING_TEST_ADAPTER === '1') {
      throw new Error('PUBLISHING_TEST_ADAPTER cannot be enabled in production.');
    }
  }
  return cached;
}
