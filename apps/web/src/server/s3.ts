import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getEnv } from './env';

/** Private S3-compatible object storage (MinIO locally, R2/S3 in production). */
export class S3Service {
  private client: S3Client | null | undefined;
  private bucket = '';
  private bucketChecked = false;

  /** Lazily configured so builds and unrelated routes never need storage env. */
  private getClient(): S3Client | null {
    if (this.client !== undefined) return this.client;
    const env = getEnv();
    this.bucket = env.S3_BUCKET;
    this.client =
      env.S3_ENDPOINT && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
        ? new S3Client({
            region: env.S3_REGION,
            endpoint: env.S3_ENDPOINT,
            forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
            credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
          })
        : null;
    return this.client;
  }

  isConfigured(): boolean {
    return this.getClient() !== null;
  }

  private requireClient(): S3Client {
    const client = this.getClient();
    if (!client) throw new Error('Object storage is not configured (S3_ENDPOINT / keys).');
    return client;
  }

  /** Best-effort bucket creation for local MinIO. */
  async ensureBucket(): Promise<void> {
    const client = this.getClient();
    if (!client || this.bucketChecked) return;
    this.bucketChecked = true;
    try {
      await client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      try {
        await client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      } catch {
        // Bucket may already exist or credentials may lack admin rights.
      }
    }
  }

  async presignPut(key: string, contentType: string, contentLength: number, expiresIn = 600): Promise<string> {
    const client = this.requireClient();
    const command = new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: contentLength });
    return getSignedUrl(client, command, { expiresIn });
  }

  async presignGet(key: string, expiresIn = 300): Promise<string> {
    const client = this.requireClient();
    return getSignedUrl(client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn });
  }

  async head(key: string): Promise<{ contentLength: number; contentType: string } | null> {
    try {
      const res = await this.requireClient().send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { contentLength: res.ContentLength ?? 0, contentType: res.ContentType ?? '' };
    } catch {
      return null;
    }
  }

  async readPrefix(key: string, bytes = 32): Promise<Buffer> {
    const res = await this.requireClient().send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${bytes - 1}` }));
    const body = res.Body as any;
    if (!body) return Buffer.alloc(0);
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }

  async delete(key: string): Promise<void> {
    await this.requireClient().send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

export const s3 = new S3Service();
