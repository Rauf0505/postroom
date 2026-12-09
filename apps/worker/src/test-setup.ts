// Worker test infrastructure. Requires local Postgres/Redis only for the
// publishing integration test; pure unit tests ignore these.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postroom:postroom@localhost:55432/postroom?schema=public';
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:56379';
process.env.TOKEN_ENCRYPTION_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
process.env.TOKEN_ENCRYPTION_KEY_VERSION = '1';
process.env.PUBLISHING_TEST_ADAPTER = '1';
process.env.LOG_LEVEL = 'silent';
