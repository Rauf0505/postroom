import { derivePostStatus, isRetryableTargetStatus } from './post-state';

const post = (statuses: string[], extra: Partial<{ draft: boolean; scheduledAt: string; status: any }> = {}) => ({
  targets: statuses.map((status) => ({ status: status as any })),
  ...extra,
});

describe('derivePostStatus', () => {
  it('is DRAFT when flagged as draft', () => {
    expect(derivePostStatus(post(['QUEUED'], { draft: true }))).toBe('DRAFT');
  });

  it('is PUBLISHED only when every target published', () => {
    expect(derivePostStatus(post(['PUBLISHED', 'PUBLISHED']))).toBe('PUBLISHED');
  });

  it('is PARTIAL when some published and others failed', () => {
    expect(derivePostStatus(post(['PUBLISHED', 'FAILED']))).toBe('PARTIAL');
    expect(derivePostStatus(post(['PUBLISHED', 'NEEDS_RECONCILIATION']))).toBe('PARTIAL');
  });

  it('is FAILED when nothing published and all respected targets failed', () => {
    expect(derivePostStatus(post(['FAILED', 'FAILED']))).toBe('FAILED');
  });

  it('is SCHEDULED while queued for a future time', () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    expect(derivePostStatus(post(['QUEUED', 'QUEUED'], { scheduledAt: future }))).toBe('SCHEDULED');
  });

  it('is PUBLISHING while any target is in flight', () => {
    expect(derivePostStatus(post(['UPLOADING', 'QUEUED']))).toBe('PUBLISHING');
  });

  it('is CANCELLED when all targets are cancelled', () => {
    expect(derivePostStatus(post(['CANCELLED', 'CANCELLED']))).toBe('CANCELLED');
  });

  it('ignores cancelled targets when judging partial success', () => {
    expect(derivePostStatus(post(['PUBLISHED', 'CANCELLED']))).toBe('PUBLISHED');
  });

  it('still reports PUBLISHING when a failure coexists with queued work', () => {
    expect(derivePostStatus(post(['FAILED', 'QUEUED']))).toBe('PUBLISHING');
  });
});

describe('isRetryableTargetStatus', () => {
  it('allows retry only for failed / reconciliation states', () => {
    expect(isRetryableTargetStatus('FAILED')).toBe(true);
    expect(isRetryableTargetStatus('NEEDS_RECONCILIATION')).toBe(true);
    expect(isRetryableTargetStatus('PUBLISHED')).toBe(false);
    expect(isRetryableTargetStatus('QUEUED')).toBe(false);
  });
});
