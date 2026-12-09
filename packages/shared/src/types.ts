/**
 * API DTOs shared between the Next.js server and the React frontend.
 * Tokens and credentials never appear in these shapes.
 */

export type Provider = 'FACEBOOK' | 'INSTAGRAM' | 'TIKTOK' | 'YOUTUBE' | 'LINKEDIN';
export type Role = 'ADMIN' | 'MANAGER' | 'EDITOR';
export type Destination = 'FEED' | 'STORY' | 'SHORT' | 'REEL';

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  role: Role;
}

export interface AccountDto {
  id: string;
  provider: Provider;
  accountName: string;
  accountType: string;
  avatarUrl: string | null;
  status: 'CONNECTED' | 'EXPIRING' | 'EXPIRED' | 'REVOKED' | 'ERROR';
  tokenExpiresAt: string | null;
  lastVerifiedAt: string | null;
}

export interface ClientDto {
  id: string;
  name: string;
  timezone: string;
  hue: number;
  archivedAt: string | null;
  accounts: AccountDto[];
  scheduledCount: number;
  createdAt: string;
}

export interface TargetDto {
  id: string;
  socialAccountId: string;
  provider: Provider;
  destination: Destination;
  accountName: string;
  status:
    | 'QUEUED'
    | 'UPLOADING'
    | 'PROCESSING'
    | 'PUBLISHED'
    | 'FAILED'
    | 'CANCELLED'
    | 'NEEDS_RECONCILIATION'
    | 'AWAITING_USER_ACTION';
  lastError: string | null;
  lastErrorCategory: string | null;
  attempts: number;
  maxAttempts: number;
  providerPostId: string | null;
  publishedAt: string | null;
}

export interface PostDto {
  id: string;
  clientId: string;
  clientName: string;
  clientHue: number;
  authorName: string;
  type: 'VIDEO' | 'PHOTO' | 'CAROUSEL';
  caption: string;
  status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHING' | 'PUBLISHED' | 'PARTIAL' | 'FAILED' | 'CANCELLED';
  scheduledAt: string | null;
  timezone: string;
  createdAt: string;
  media: Array<{ id: string; filename: string; mimeType: string; kind: 'IMAGE' | 'VIDEO'; url: string | null }>;
  targets: TargetDto[];
  providerSettings: Record<string, unknown>;
}

export interface MemberDto {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: Role;
  clientIds: string[];
  isSelf: boolean;
}

export interface InvitationDto {
  id: string;
  email: string;
  role: Role;
  clientIds: string[];
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
}

export interface DashboardDto {
  scheduled: number;
  publishedThisWeek: number;
  failed: number;
  loginsToRenew: number;
  needsAttention: PostDto[];
  next48Hours: PostDto[];
  clients: ClientDto[];
}

export interface MetricDto {
  metricName: string;
  value: number | null;
  measuredAt: string;
  source: string;
}

export interface AccountAnalyticsDto {
  accountId: string;
  provider: Provider;
  clientId: string;
  clientName: string;
  accountName: string;
  followers: number | null;
  reach: number | null;
  engagementRate: number | null;
  posts: number | null;
  change: number | null;
  series: Array<{ date: string; value: number }>;
  stale: boolean;
  unavailable: boolean;
}

export interface AnalyticsOverviewDto {
  range: 7 | 30;
  generatedAt: string;
  accounts: AccountAnalyticsDto[];
  totals: {
    followers: number | null;
    reach: number | null;
    averageEngagement: number | null;
    posts: number | null;
  };
  notes: string[];
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export interface ApiError {
  statusCode: number;
  error: string;
  message: string | string[];
  requestId?: string;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
