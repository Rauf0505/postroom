import { createHmac, randomUUID } from 'node:crypto';

export interface ImageKitConfig {
  publicKey: string;
  privateKey: string;
  urlEndpoint: string;
  uploadUrl?: string;
  apiUrl?: string;
}

export interface ImageKitUploadTicket {
  uploadUrl: string;
  token: string;
  expire: number;
  signature: string;
  publicKey: string;
  fileName: string;
  folder: string;
  fields: Record<string, string>;
}

export interface ImageKitFileDetails {
  fileId: string;
  name?: string;
  filePath?: string;
  url: string;
  thumbnailUrl?: string;
  mime?: string;
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
  fileType?: string;
  createdAt?: string;
}

export class ImageKitError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'ImageKitError';
  }
}

export function safeImageKitFilename(name: string): string {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 180) || 'file';
  return base.replace(/\s+/g, '_');
}

/**
 * ImageKit.io client. Only server-side code sees the private key. Published
 * media is private in ImageKit; short-lived signed URLs are issued after the
 * caller has already checked Postroom tenant/client ownership.
 */
export class ImageKitClient {
  constructor(private readonly config: ImageKitConfig) {}

  static fromEnv(env: { [key: string]: string | undefined }): ImageKitClient {
    return new ImageKitClient({
      publicKey: env.IMAGEKIT_PUBLIC_KEY ?? '',
      privateKey: env.IMAGEKIT_PRIVATE_KEY ?? '',
      urlEndpoint: env.IMAGEKIT_URL_ENDPOINT ?? '',
      uploadUrl: env.IMAGEKIT_UPLOAD_URL ?? 'https://upload.imagekit.io/api/v1/files/upload',
      apiUrl: env.IMAGEKIT_API_URL ?? 'https://api.imagekit.io',
    });
  }

  isConfigured(): boolean {
    return Boolean(this.config.publicKey && this.config.privateKey && this.config.urlEndpoint);
  }

  private requireConfigured(): void {
    if (!this.isConfigured()) throw new ImageKitError('ImageKit is not configured.');
  }

  get publicKey(): string {
    return this.config.publicKey;
  }

  get urlEndpoint(): string {
    return this.config.urlEndpoint;
  }

  createUploadTicket(input: { fileName: string; folder: string }): ImageKitUploadTicket {
    this.requireConfigured();
    const token = randomUUID();
    const expire = Math.floor(Date.now() / 1000) + 600; // under ImageKit's 1-hour maximum
    const signature = createHmac('sha1', this.config.privateKey).update(`${token}${expire}`).digest('hex');
    const fileName = safeImageKitFilename(input.fileName);
    const folder = input.folder.replace(/^\/+|\/+$/g, '').replace(/\.\./g, '_');
    const uploadUrl = this.config.uploadUrl || 'https://upload.imagekit.io/api/v1/files/upload';
    return {
      uploadUrl,
      token,
      expire,
      signature,
      publicKey: this.config.publicKey,
      fileName,
      folder: `/${folder}`,
      fields: {
        token,
        expire: String(expire),
        signature,
        publicKey: this.config.publicKey,
        fileName,
        folder: `/${folder}`,
        useUniqueFileName: 'true',
        isPrivateFile: 'true',
        isPublished: 'true',
        overwriteFile: 'false',
        responseFields: 'mime,isPublished,isPrivateFile,metadata',
      },
    };
  }

  /** Signs an ImageKit URL. `expiresInSeconds` must be positive for short-lived URLs. */
  signedUrl(url: string, expiresInSeconds = 300): string {
    this.requireConfigured();
    let endpoint = this.config.urlEndpoint;
    if (!endpoint.endsWith('/')) endpoint += '/';
    const expireTimestamp = Math.floor(Date.now() / 1000) + expiresInSeconds;
    let toSign = url.replace(endpoint, '');
    toSign += String(expireTimestamp);
    const signature = createHmac('sha1', this.config.privateKey).update(toSign).digest('hex');
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}ik-t=${expireTimestamp}&ik-s=${signature}`;
  }

  async fileDetails(fileId: string): Promise<ImageKitFileDetails> {
    this.requireConfigured();
    const res = await this.request(`/v1/files/${encodeURIComponent(fileId)}/details`, { method: 'GET' });
    return (await res.json()) as ImageKitFileDetails;
  }

  async urlForFile(fileId: string): Promise<string> {
    const details = await this.fileDetails(fileId);
    if (!details.url) throw new ImageKitError('ImageKit did not return a URL for this file.');
    return details.url;
  }

  async mediaUrl(fileId: string, expiresInSeconds = 3600): Promise<string> {
    return this.signedUrl(await this.urlForFile(fileId), expiresInSeconds);
  }

  async deleteFile(fileId: string): Promise<void> {
    if (!fileId || fileId.startsWith('pending:')) return;
    await this.request(`/v1/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' }, true);
  }

  private async request(path: string, init: RequestInit, allowNotFound = false): Promise<Response> {
    this.requireConfigured();
    const apiUrl = (this.config.apiUrl || 'https://api.imagekit.io').replace(/\/$/, '');
    const authorization = `Basic ${Buffer.from(`${this.config.privateKey}:`).toString('base64')}`;
    let res: Response;
    try {
      res = await fetch(`${apiUrl}${path}`, {
        ...init,
        headers: { authorization, accept: 'application/json', ...(init.headers ?? {}) },
      });
    } catch {
      throw new ImageKitError('Network error contacting ImageKit.');
    }
    if (!res.ok && !(allowNotFound && res.status === 404)) {
      let detail = '';
      try {
        const body = (await res.json()) as { message?: string };
        detail = body.message ? `: ${body.message.slice(0, 300)}` : '';
      } catch {
        // ignore
      }
      throw new ImageKitError(`ImageKit request failed (HTTP ${res.status})${detail}`, res.status);
    }
    return res;
  }
}
