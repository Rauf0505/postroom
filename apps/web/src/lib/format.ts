import { PLATFORM_CAPABILITIES, type Provider } from '@postroom/shared';

export const providerLabel = (p: Provider): string => PLATFORM_CAPABILITIES[p]?.label ?? p;
export const providerShort = (p: Provider): string => PLATFORM_CAPABILITIES[p]?.short ?? p.slice(0, 2);
export const providerColor = (p: Provider): string => `var(${PLATFORM_CAPABILITIES[p]?.colorVar ?? '--p-fb'})`;

export function fmtDate(iso: string | Date | null, tz = 'Asia/Karachi'): string {
  if (!iso) return 'No date';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

export function fmtTime(iso: string | Date | null, tz = 'Asia/Karachi'): string {
  if (!iso) return '--:--';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function fmtDateTime(iso: string | Date | null, tz = 'Asia/Karachi'): string {
  if (!iso) return 'No time set';
  return `${fmtDate(iso, tz)}, ${fmtTime(iso, tz)}`;
}

export function whenLabel(iso: string | null, tz = 'Asia/Karachi'): string {
  if (!iso) return 'Draft';
  const d = new Date(iso);
  const now = new Date();
  const dayKey = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  const k = dayKey(d);
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getTime() + 24 * 3600 * 1000));
  const yesterday = dayKey(new Date(now.getTime() - 24 * 3600 * 1000));
  if (k === today) return 'Today';
  if (k === tomorrow) return 'Tomorrow';
  if (k === yesterday) return 'Yesterday';
  return fmtDate(d, tz);
}

export function dayKey(iso: string | Date, tz = 'Asia/Karachi'): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}

export function kfmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}

export const POST_STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  SCHEDULED: 'Scheduled',
  PUBLISHING: 'Publishing',
  PUBLISHED: 'Published',
  PARTIAL: 'Partly published',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};

export const TARGET_STATUS_LABEL: Record<string, string> = {
  QUEUED: 'Queued',
  UPLOADING: 'Uploading',
  PROCESSING: 'Processing',
  PUBLISHED: 'Published',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  NEEDS_RECONCILIATION: 'Check needed',
  AWAITING_USER_ACTION: 'Action needed',
};

export function statusClass(status: string): string {
  const map: Record<string, string> = {
    DRAFT: 'draft',
    SCHEDULED: 'scheduled',
    PUBLISHING: 'publishing',
    PUBLISHED: 'published',
    PARTIAL: 'partial',
    FAILED: 'failed',
    CANCELLED: 'cancelled',
    QUEUED: 'scheduled',
    UPLOADING: 'publishing',
    PROCESSING: 'publishing',
    NEEDS_RECONCILIATION: 'partial',
    AWAITING_USER_ACTION: 'partial',
  };
  return map[status] ?? 'draft';
}
