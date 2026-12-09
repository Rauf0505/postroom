import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from './env';

let client: S3Client | null = null;

function s3(): S3Client | null {
  const e = env();
  if (!e.S3_ENDPOINT || !e.S3_ACCESS_KEY_ID || !e.S3_SECRET_ACCESS_KEY) return null;
  if (!client) {
    client = new S3Client({
      region: e.S3_REGION,
      endpoint: e.S3_ENDPOINT,
      forcePathStyle: e.S3_FORCE_PATH_STYLE === 'true',
      credentials: { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY },
    });
  }
  return client;
}

export function isStorageConfigured(): boolean {
  return s3() !== null;
}

/**
 * Short-lived signed URL the provider can pull media from. Lifetime is long
 * enough for provider ingestion (1 hour) and scoped to one object key.
 * Providers that require verified domains (e.g. TikTok PULL_FROM_URL) may
 * reject this until a verified media domain is configured.
 */
export async function mediaUrl(storageKey: string): Promise<string> {
  const c = s3();
  if (!c) throw new Error('Object storage is not configured in the worker.');
  return getSignedUrl(c, new GetObjectCommand({ Bucket: env().S3_BUCKET, Key: storageKey }), { expiresIn: 3600 });
}
