// Jest setup: local test infrastructure only.
(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postroom:postroom@localhost:55432/postroom?schema=public';
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:56379';
process.env.SESSION_SECRET = 'test-session-secret-at-least-32-characters-long';
process.env.TOKEN_ENCRYPTION_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
process.env.TOKEN_ENCRYPTION_KEY_VERSION = '1';
process.env.APP_BASE_URL = 'http://localhost:3100';
process.env.API_BASE_URL = 'http://localhost:3100';
process.env.COOKIE_SECURE = 'false';
delete process.env.SMTP_HOST;
delete process.env.PUBLISHING_TEST_ADAPTER;
