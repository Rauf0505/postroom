import type { Provider } from '@postroom/shared';

export type ErrorCategory = 'AUTH' | 'PERMISSION' | 'VALIDATION' | 'RATE_LIMIT' | 'PROVIDER_ERROR' | 'NETWORK' | 'UNKNOWN';

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly category: ErrorCategory,
    readonly retryable: boolean,
    readonly httpStatus?: number,
    readonly retryAfterSeconds?: number,
    readonly providerRequestId?: string,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface ProviderCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  apiVersion?: string;
  extra?: Record<string, string>;
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scopes: string[];
  tokenType?: string;
  raw?: Record<string, unknown>;
}

export interface DiscoveredAccount {
  externalAccountId: string;
  name: string;
  type: string;
  avatarUrl?: string;
  /** Extra provider context, e.g. parent Page id for Instagram. */
  metadata?: Record<string, string>;
}

export interface AuthorizationParams {
  state: string;
  codeChallenge?: string;
  /** Prompt for consent/offline access where supported. */
  forceConsent?: boolean;
}

export interface PublishMedia {
  /** Short-lived, provider-reachable HTTPS URL. */
  url: string;
  mimeType: string;
  kind: 'IMAGE' | 'VIDEO';
}

export interface PublishInput {
  accessToken: string;
  externalAccountId: string;
  accountType: string;
  accountMetadata?: Record<string, string>;
  destination: 'FEED' | 'STORY' | 'SHORT' | 'REEL';
  caption: string;
  title?: string;
  media: PublishMedia[];
  settings: Record<string, unknown>;
  /** Set when resuming a multi-step publish (e.g. Instagram container). */
  providerContainerId?: string;
  providerUploadId?: string;
  /** Provider id stored by an earlier attempt (for status polling). */
  providerPostId?: string;
}

export type PublishOutcome = 'PUBLISHED' | 'PROCESSING' | 'AWAITING_USER_ACTION';

export interface PublishResult {
  outcome: PublishOutcome;
  providerPostId?: string;
  providerContainerId?: string;
  providerUploadId?: string;
  /** Human-readable status when not yet published. */
  detail?: string;
  /** Provider URL for the published post, when returned. */
  permalink?: string;
}

export interface ValidateResult {
  ok: boolean;
  accountName?: string;
  expiresAt?: Date;
  scopes?: string[];
  detail?: string;
}

export interface MetricSample {
  metricName: string;
  value: number | null;
  periodStart: Date;
  periodEnd: Date;
  measuredAt: Date;
  source: string;
}

export interface AnalyticsInput {
  accessToken: string;
  externalAccountId: string;
  accountType: string;
  accountMetadata?: Record<string, string>;
  from: Date;
  to: Date;
}

export interface PostAnalyticsInput extends AnalyticsInput {
  providerPostId: string;
}

/**
 * The single contract every social provider adapter implements.
 * Adapters never persist credentials; the API/worker owns storage.
 */
export interface ProviderAdapter {
  readonly provider: Provider;
  isConfigured(): boolean;
  getAuthorizationUrl(params: AuthorizationParams): string;
  exchangeCode(code: string, codeVerifier?: string): Promise<OAuthTokens>;
  refresh?(tokens: OAuthTokens): Promise<OAuthTokens>;
  revoke?(tokens: OAuthTokens): Promise<void>;
  discoverAccounts(tokens: OAuthTokens): Promise<DiscoveredAccount[]>;
  /**
   * Optional: exchange a user-level token for the account-level token that
   * publishing needs (e.g. a Facebook Page token). Called during account
   * selection; the result is what gets encrypted and stored.
   */
  resolveAccountTokens?(tokens: OAuthTokens, account: DiscoveredAccount): Promise<OAuthTokens>;
  validate(tokens: OAuthTokens, externalAccountId: string): Promise<ValidateResult>;
  publish(input: PublishInput): Promise<PublishResult>;
  /** Poll an asynchronous publish (e.g. Instagram container, TikTok publish). */
  checkPublishStatus?(input: PublishInput): Promise<PublishResult>;
  fetchAccountMetrics(input: AnalyticsInput): Promise<MetricSample[]>;
  fetchPostMetrics?(input: PostAnalyticsInput): Promise<MetricSample[]>;
}

export interface AdapterEnv {
  [key: string]: string | undefined;
}
