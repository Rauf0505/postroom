import type { Provider } from '@postroom/shared';
import { AdapterEnv, ProviderAdapter, ProviderCredentials } from './types';
import { FacebookAdapter } from './facebook';
import { InstagramAdapter } from './instagram';
import { TikTokAdapter } from './tiktok';
import { YouTubeAdapter } from './youtube';
import { LinkedInAdapter } from './linkedin';
import { TestAdapter } from './test-adapter';

function credentials(env: AdapterEnv, id: string, secret: string, redirect: string, version?: string): ProviderCredentials {
  return {
    clientId: env[id] ?? '',
    clientSecret: env[secret] ?? '',
    redirectUri: env[redirect] ?? '',
    apiVersion: version ? env[version] : undefined,
    extra: { linkedinOrgScopes: env.LINKEDIN_ORG_SCOPES ?? 'false' },
  };
}

function build(provider: Provider, env: AdapterEnv): ProviderAdapter {
  switch (provider) {
    case 'FACEBOOK':
      return new FacebookAdapter(credentials(env, 'META_APP_ID', 'META_APP_SECRET', 'META_REDIRECT_URI', 'FACEBOOK_API_VERSION'));
    case 'INSTAGRAM':
      return new InstagramAdapter(
        credentials(env, 'INSTAGRAM_CLIENT_ID', 'INSTAGRAM_CLIENT_SECRET', 'INSTAGRAM_REDIRECT_URI', 'FACEBOOK_API_VERSION'),
      );
    case 'TIKTOK':
      return new TikTokAdapter(credentials(env, 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI'));
    case 'YOUTUBE':
      return new YouTubeAdapter(credentials(env, 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'));
    case 'LINKEDIN':
      return new LinkedInAdapter(credentials(env, 'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_REDIRECT_URI', 'LINKEDIN_API_VERSION'));
    default:
      throw new Error(`Unknown provider: ${String(provider)}`);
  }
}

/**
 * Builds the adapter for a provider. Returns the TEST adapter only when
 * explicitly enabled outside production; otherwise real adapters that report
 * `isConfigured() === false` when credentials are missing.
 */
export function createAdapter(provider: Provider, env: AdapterEnv): ProviderAdapter {
  const useTest = env.PUBLISHING_TEST_ADAPTER === '1' && env.NODE_ENV !== 'production';
  if (useTest) return new TestAdapter(provider);
  return build(provider, env);
}

export function isProviderConfigured(provider: Provider, env: AdapterEnv): boolean {
  return createAdapter(provider, env).isConfigured();
}
