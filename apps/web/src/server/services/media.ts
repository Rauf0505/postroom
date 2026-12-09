import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../errors';
import { prisma } from '../prisma';
import type { AuthContext } from '../auth-context';
import { assertClientAccess } from '../access';
import { ImageKitClient, safeImageKitFilename } from '@postroom/integrations';


const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const IMAGE_MAX = 25 * 1024 * 1024;
const VIDEO_MAX = 500 * 1024 * 1024;

export function safeFilename(name: string): string {
  return safeImageKitFilename(name);
}

/** Magic-number sniffing so a client cannot claim an HTML file is an image. */
export function sniffMediaKind(buf: Buffer): 'IMAGE' | 'VIDEO' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'IMAGE';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'IMAGE';
  if (buf.subarray(0, 3).toString('ascii') === 'GIF') return 'IMAGE';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'IMAGE';
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'VIDEO';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'VIDEO';
  return null;
}

export class MediaService {
  private readonly imageKit = ImageKitClient.fromEnv(process.env);

  private requireStorage(): void {
    if (!this.imageKit.isConfigured()) throw new ServiceUnavailableError('ImageKit object storage is not configured on this server.');
  }

  async uploadUrl(auth: AuthContext, input: { clientId: string; filename: string; mimeType: string; sizeBytes: number }) {
    this.requireStorage();
    assertClientAccess(auth, input.clientId);
    const client = await prisma.client.findFirst({
      where: { id: input.clientId, workspaceId: auth.workspace.id, archivedAt: null },
    });
    if (!client) throw new NotFoundError('Client not found.');

    const isImage = IMAGE_TYPES.has(input.mimeType);
    const isVideo = VIDEO_TYPES.has(input.mimeType);
    if (!isImage && !isVideo) throw new BadRequestError('Unsupported file type. Use JPEG/PNG/WebP/GIF images or MP4/MOV/WebM video.');
    if (isImage && input.sizeBytes > IMAGE_MAX) throw new BadRequestError('Images are limited to 25 MB.');
    if (isVideo && input.sizeBytes > VIDEO_MAX) throw new BadRequestError('Videos are limited to 500 MB.');

    const pendingId = `pending:${crypto.randomUUID()}`;
    const folder = `ws/${auth.workspace.id}/clients/${input.clientId}/${new Date().toISOString().slice(0, 10)}`;
    const ticket = this.imageKit.createUploadTicket({ fileName: input.filename, folder });
    const asset = await prisma.mediaAsset.create({
      data: {
        workspaceId: auth.workspace.id,
        clientId: input.clientId,
        uploadedById: auth.user.id,
        storageKey: pendingId,
        originalFilename: input.filename.slice(0, 255),
        mimeType: input.mimeType,
        kind: isImage ? 'IMAGE' : 'VIDEO',
        sizeBytes: BigInt(input.sizeBytes),
        status: 'PENDING',
      },
    });
    return {
      mediaAssetId: asset.id,
      uploadUrl: ticket.uploadUrl,
      method: 'POST' as const,
      headers: {},
      fields: ticket.fields,
      expiresIn: 600,
      expiresAt: new Date(ticket.expire * 1000).toISOString(),
    };
  }

  async complete(
    auth: AuthContext,
    input: { mediaAssetId: string; providerFileId?: string; checksum?: string; width?: number; height?: number; durationSeconds?: number },
  ) {
    this.requireStorage();
    const asset = await prisma.mediaAsset.findFirst({
      where: { id: input.mediaAssetId, workspaceId: auth.workspace.id, deletedAt: null },
    });
    if (!asset) throw new NotFoundError('Media not found.');
    assertClientAccess(auth, asset.clientId);

    const providerFileId = input.providerFileId?.trim();
    if (!providerFileId) throw new BadRequestError('ImageKit did not return a file id.');

    let verified;
    try {
      verified = await this.imageKit.fileDetails(providerFileId);
    } catch (err) {
      await this.imageKit.deleteFile(providerFileId).catch(() => undefined);
      throw new BadRequestError(`ImageKit verification failed: ${(err as Error).message}`);
    }

    const expectedSize = Number(asset.sizeBytes);
    const actualSize = verified.size;
    const actualMime = verified.mime ?? '';
    const expectedFolder = `ws/${asset.workspaceId}/clients/${asset.clientId}/`.replace(/^\//, '');
    const verifiedPath = (verified.filePath ?? '').replace(/^\/+/, '');
    const checks = [
      [verified.fileId === providerFileId, 'provider file id mismatch'],
      [actualSize === expectedSize, 'uploaded file size does not match the declared size'],
      [actualMime === asset.mimeType, 'uploaded MIME type does not match the declared type'],
      [verifiedPath ? verifiedPath.startsWith(expectedFolder) : false, 'uploaded file is not in the tenant folder'],
      [asset.kind === 'IMAGE' ? actualMime.startsWith('image/') : actualMime.startsWith('video/'), 'uploaded content kind mismatch'],
    ] as const;
    const failed = checks.find(([ok]) => !ok);
    if (failed) {
      await this.imageKit.deleteFile(providerFileId).catch(() => undefined);
      throw new BadRequestError(`Uploaded file verification failed: ${failed[1]}.`);
    }

    const sniffed = await readRemotePrefix(this.imageKit.signedUrl(verified.url, 300));
    const kind = sniffed ? sniffMediaKind(sniffed) : null;
    if (kind !== asset.kind) {
      await this.imageKit.deleteFile(providerFileId).catch(() => undefined);
      throw new BadRequestError('Uploaded file content does not match the declared media type.');
    }

    const updated = await prisma.mediaAsset.update({
      where: { id: asset.id },
      data: {
        storageKey: providerFileId,
        status: 'UPLOADED',
        checksum: input.checksum ?? null,
        width: verified.width ?? input.width ?? null,
        height: verified.height ?? input.height ?? null,
        durationSeconds: verified.duration ?? input.durationSeconds ?? null,
        sizeBytes: actualSize ? BigInt(actualSize) : asset.sizeBytes,
      },
    });
    return {
      id: updated.id,
      filename: updated.originalFilename,
      mimeType: updated.mimeType,
      kind: updated.kind,
      status: updated.status,
      note: 'Verified ImageKit upload. Server-side FFprobe metadata is a separate processing step.',
    };
  }

  async list(auth: AuthContext, clientId?: string) {
    this.requireStorage();
    if (clientId) assertClientAccess(auth, clientId);
    const assets = await prisma.mediaAsset.findMany({
      where: {
        workspaceId: auth.workspace.id,
        deletedAt: null,
        ...(clientId ? { clientId } : auth.membership.role === 'ADMIN' ? {} : { clientId: { in: auth.clientIds } }),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return Promise.all(
      assets.map(async (a) => ({
        id: a.id,
        clientId: a.clientId,
        filename: a.originalFilename,
        mimeType: a.mimeType,
        kind: a.kind,
        sizeBytes: Number(a.sizeBytes),
        status: a.status,
        width: a.width,
        height: a.height,
        durationSeconds: a.durationSeconds,
        createdAt: a.createdAt.toISOString(),
        downloadUrl: a.status === 'UPLOADED' ? await this.imageKit.mediaUrl(a.storageKey, 300).catch(() => null) : null,
      })),
    );
  }

  async downloadUrl(auth: AuthContext, id: string) {
    this.requireStorage();
    const asset = await prisma.mediaAsset.findFirst({ where: { id, workspaceId: auth.workspace.id, deletedAt: null } });
    if (!asset) throw new NotFoundError('Media not found.');
    assertClientAccess(auth, asset.clientId);
    return { url: await this.imageKit.mediaUrl(asset.storageKey, 300), expiresIn: 300 };
  }

  async remove(auth: AuthContext, id: string) {
    const asset = await prisma.mediaAsset.findFirst({ where: { id, workspaceId: auth.workspace.id, deletedAt: null } });
    if (!asset) throw new NotFoundError('Media not found.');
    assertClientAccess(auth, asset.clientId);
    await prisma.mediaAsset.update({ where: { id }, data: { deletedAt: new Date() } });
    if (this.imageKit.isConfigured()) await this.imageKit.deleteFile(asset.storageKey).catch(() => undefined);
    return { ok: true };
  }
}

async function readRemotePrefix(url: string): Promise<Buffer | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url, { headers: { range: 'bytes=0-31' }, signal: controller.signal });
      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      const { value } = await reader.read();
      await reader.cancel().catch(() => undefined);
      return value ? Buffer.from(value) : null;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export const mediaService = new MediaService();
