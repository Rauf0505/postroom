import type { Provider } from '@postroom/shared';
import {
  AnalyticsInput,
  AuthorizationParams,
  DiscoveredAccount,
  MetricSample,
  OAuthTokens,
  ProviderAdapter,
  PublishInput,
  PublishResult,
  ValidateResult,
} from './types';
import { ProviderError } from './types';

/**
 * Explicitly labeled TEST adapter for local development and automated tests.
 * It never touches a real social network and is refused in production by the
 * registry. Every record it creates is marked with source `test_adapter`.
 */
export class TestAdapter implements ProviderAdapter {
  constructor(readonly provider: Provider = 'FACEBOOK') {}

  isConfigured(): boolean {
    return true;
  }

  getAuthorizationUrl({ state }: AuthorizationParams): string {
    const base = process.env.API_BASE_URL ?? 'http://localhost:3100';
    return `${base}/test-oauth/authorize?state=${encodeURIComponent(state)}&provider=${this.provider}`;
  }

  async exchangeCode(): Promise<OAuthTokens> {
    return {
      accessToken: 'test-adapter-token',
      refreshToken: 'test-adapter-refresh',
      expiresAt: new Date(Date.now() + 3600_000),
      scopes: ['test'],
      tokenType: 'Bearer',
    };
  }

  async discoverAccounts(): Promise<DiscoveredAccount[]> {
    return [{ externalAccountId: 'test-account-1', name: 'Test Account', type: 'TEST' }];
  }

  async validate(): Promise<ValidateResult> {
    return { ok: true, accountName: 'Test Account', scopes: ['test'] };
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    if (input.caption.includes('[fail-permanent]')) {
      throw new ProviderError('TEST ADAPTER: permanent validation failure', 'VALIDATION', false);
    }
    if (input.caption.includes('[fail]')) {
      throw new ProviderError('TEST ADAPTER: transient failure', 'PROVIDER_ERROR', true);
    }
    if (input.caption.includes('[processing]')) {
      return { outcome: 'PROCESSING', providerContainerId: `test-container-${Date.now()}`, detail: 'TEST ADAPTER: processing' };
    }
    return { outcome: 'PUBLISHED', providerPostId: `test-post-${Date.now()}` };
  }

  async checkPublishStatus(input: PublishInput): Promise<PublishResult> {
    if (input.caption.includes('[fail]')) {
      throw new ProviderError('TEST ADAPTER: transient failure after processing', 'PROVIDER_ERROR', true);
    }
    return { outcome: 'PUBLISHED', providerPostId: `test-post-${Date.now()}` };
  }

  async fetchAccountMetrics(input: AnalyticsInput): Promise<MetricSample[]> {
    const measuredAt = new Date();
    return [
      { metricName: 'followers', value: 1234, periodStart: input.from, periodEnd: input.to, measuredAt, source: 'test_adapter' },
      { metricName: 'reach_unique', value: 567, periodStart: input.from, periodEnd: input.to, measuredAt, source: 'test_adapter' },
    ];
  }
}
