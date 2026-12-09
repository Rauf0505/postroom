import { ImageKitClient } from '@postroom/integrations';
import { env } from './env';

let imageKit: ImageKitClient | null = null;

function client(): ImageKitClient {
  if (!imageKit) imageKit = ImageKitClient.fromEnv(process.env);
  return imageKit;
}

export function isStorageConfigured(): boolean {
  return client().isConfigured();
}

/**
 * Short-lived signed ImageKit URL the provider can pull media from. `storageKey`
 * is the verified ImageKit `fileId`. Lifetime is 1 hour for provider ingestion.
 * Providers requiring verified domains can validate ImageKit's URL endpoint.
 */
export async function mediaUrl(storageKey: string): Promise<string> {
  void env();
  if (!client().isConfigured()) throw new Error('ImageKit storage is not configured in the worker.');
  return client().mediaUrl(storageKey, 3600);
}
