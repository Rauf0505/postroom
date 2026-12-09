import pino from 'pino';
import { env } from './env';

/**
 * Structured logs with secret redaction. Never log tokens, authorization
 * headers, cookies or raw request bodies.
 */
export const logger = pino({
  level: env().LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'accessToken',
      'refreshToken',
      '*.accessToken',
      '*.refreshToken',
      'password',
      '*.password',
    ],
    censor: '[redacted]',
  },
  base: { service: 'postroom-worker', pid: process.pid },
});
