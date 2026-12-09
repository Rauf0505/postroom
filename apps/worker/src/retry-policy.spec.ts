import { classifyFailure } from './retry-policy';

describe('classifyFailure', () => {
  it('never retries permanent categories', () => {
    for (const category of ['AUTH', 'PERMISSION', 'VALIDATION'] as const) {
      const d = classifyFailure(category, 400, 1);
      expect(d.terminal).toBe(true);
      expect(d.retryable).toBe(false);
      expect(d.ambiguous).toBe(false);
    }
  });

  it('treats network failures as ambiguous, not retryable', () => {
    const d = classifyFailure('NETWORK', undefined, 1);
    expect(d.ambiguous).toBe(true);
    expect(d.retryable).toBe(false);
  });

  it('treats provider errors without a status as ambiguous', () => {
    expect(classifyFailure('PROVIDER_ERROR', undefined, 1).ambiguous).toBe(true);
    expect(classifyFailure('PROVIDER_ERROR', 500, 1).retryable).toBe(true);
  });

  it('backs off exponentially and caps at 30 minutes', () => {
    expect(classifyFailure('RATE_LIMIT', 429, 1).backoffSeconds).toBe(30);
    expect(classifyFailure('RATE_LIMIT', 429, 2).backoffSeconds).toBe(60);
    expect(classifyFailure('RATE_LIMIT', 429, 4).backoffSeconds).toBe(240);
    expect(classifyFailure('RATE_LIMIT', 429, 20).backoffSeconds).toBe(1800);
  });

  it('honours Retry-After when it is longer', () => {
    expect(classifyFailure('RATE_LIMIT', 429, 1, 600).backoffSeconds).toBe(600);
    expect(classifyFailure('RATE_LIMIT', 429, 5, 10).backoffSeconds).toBe(480);
  });

  it('does not schedule backoff for terminal or ambiguous results', () => {
    expect(classifyFailure('AUTH', 401, 3).backoffSeconds).toBe(0);
    expect(classifyFailure('UNKNOWN', undefined, 3).backoffSeconds).toBe(0);
  });
});
