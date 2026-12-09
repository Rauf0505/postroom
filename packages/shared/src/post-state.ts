/**
 * Post/target state machine shared by the API, worker and frontend.
 * The database enums mirror these string unions.
 */

export type TargetStatus =
  | 'QUEUED'
  | 'UPLOADING'
  | 'PROCESSING'
  | 'PUBLISHED'
  | 'FAILED'
  | 'CANCELLED'
  | 'NEEDS_RECONCILIATION'
  | 'AWAITING_USER_ACTION';

export type PostStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'PUBLISHING'
  | 'PUBLISHED'
  | 'PARTIAL'
  | 'FAILED'
  | 'CANCELLED';

export interface TargetLike {
  status: TargetStatus;
}

export interface PostLike {
  draft?: boolean;
  status?: PostStatus;
  scheduledAt?: Date | string | null;
  targets: TargetLike[];
}

const IN_FLIGHT: TargetStatus[] = ['UPLOADING', 'PROCESSING'];
const PENDING: TargetStatus[] = ['QUEUED'];
const PROBLEM: TargetStatus[] = ['FAILED', 'NEEDS_RECONCILIATION', 'AWAITING_USER_ACTION'];

export function isTerminalTargetStatus(status: TargetStatus): boolean {
  return status === 'PUBLISHED' || status === 'FAILED' || status === 'CANCELLED' || status === 'NEEDS_RECONCILIATION';
}

export function isRetryableTargetStatus(status: TargetStatus): boolean {
  return status === 'FAILED' || status === 'NEEDS_RECONCILIATION';
}

/** Whether a target may be published right now. */
export function canPublishTarget(status: TargetStatus): boolean {
  return status === 'QUEUED' || (status === 'FAILED' && false);
}

/**
 * Derives the aggregate post status from its targets.
 * Partial success is explicit: some targets published, others failed.
 */
export function derivePostStatus(post: PostLike): PostStatus {
  if (post.draft) return 'DRAFT';
  if (post.status === 'CANCELLED') return 'CANCELLED';

  const targets = post.targets;
  if (!targets.length) return 'DRAFT';

  const statuses = targets.map((t) => t.status);
  const count = (s: TargetStatus) => statuses.filter((x) => x === s).length;

  const published = count('PUBLISHED');
  const failed = PROBLEM.reduce((n, s) => n + count(s), 0);
  const cancelled = count('CANCELLED');
  const active = statuses.length - cancelled;

  if (active === 0) return 'CANCELLED';
  if (published === active) return 'PUBLISHED';
  if (published > 0 && failed > 0 && published + failed === active) return 'PARTIAL';
  if (published > 0 && failed > 0 && inFlightOrPending(statuses)) return 'PUBLISHING';
  if (IN_FLIGHT.some((s) => statuses.includes(s))) return 'PUBLISHING';
  if (PENDING.some((s) => statuses.includes(s))) {
    // A queued target whose post time is in the past (or has no time yet) is
    // actively being worked; a future-scheduled post stays SCHEDULED.
    return !post.scheduledAt || new Date(post.scheduledAt).getTime() <= Date.now() ? 'PUBLISHING' : 'SCHEDULED';
  }
  if (failed > 0 && published === 0) return 'FAILED';
  if (failed > 0 && published > 0) return 'PARTIAL';
  return 'SCHEDULED';
}

function inFlightOrPending(statuses: TargetStatus[]): boolean {
  return statuses.some((s) => IN_FLIGHT.includes(s) || PENDING.includes(s));
}

/** Targets that should be retried after a reconnect, only with explicit confirmation. */
export function failedAuthTargets<T extends { status: TargetStatus; lastErrorCategory?: string | null }>(targets: T[]): T[] {
  return targets.filter((t) => (t.status === 'FAILED' || t.status === 'AWAITING_USER_ACTION') && t.lastErrorCategory === 'AUTH');
}
