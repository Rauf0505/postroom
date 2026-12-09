import { randomUUID } from 'node:crypto';
import { prisma } from '../prisma';
import { s3 } from '../s3';
import type { AuthContext } from '../auth-context';
import { assertClientAccess } from '../access';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../errors';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const IMAGE_MAX = 25 * 1024 * 1024;
const VIDEO_MAX = 500 * 1024 * 1024;

export function safeFilename(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'file'
  );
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
  private requireStorage(): void {
    if (!s3.isConfigured()) throw new ServiceUnavailableError('Object storage is not configured on this server.');
  }

  async uploadUrl(
    auth: AuthContext,
    input: { clientId: string; filename: string; mimeType: string; sizeBytes: number },
  ) {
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

    await s3.ensureBucket();
    const key = `ws/${auth.workspace.id}/clients/${input.clientId}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}-${safeFilename(input.filename)}`;
    const asset = await prisma.mediaAsset.create({
      data: {
        workspaceId: auth.workspace.id,
        clientId: input.clientId,
        uploadedById: auth.user.id,
        storageKey: key,
        originalFilename: input.filename.slice(0, 255),
        mimeType: input.mimeType,
        kind: isImage ? 'IMAGE' : 'VIDEO',
        sizeBytes: BigInt(input.sizeBytes),
        status: 'PENDING',
      },
    });
    const uploadUrl = await s3.presignPut(key, input.mimeType, input.sizeBytes);
    return {
      mediaAssetId: asset.id,
      uploadUrl,
      method: 'PUT' as const,
      headers: { 'content-type': input.mimeType },
      expiresIn: 600,
    };
  }

  async complete(
    auth: AuthContext,
    input: { mediaAssetId: string; checksum?: string; width?: number; height?: number; durationSeconds?: number },
  ) {
    this.requireStorage();
    const asset = await prisma.mediaAsset.findFirst({
      where: { id: input.mediaAssetId, workspaceId: auth.workspace.id, deletedAt: null },
    });
    if (!asset) throw new NotFoundError('Media not found.');
    assertClientAccess(auth, asset.clientId);

    const head = await s3.head(asset.storageKey);
    if (!head) throw new BadRequestError('The file was not uploaded. Upload it first.');
    if (BigInt(head.contentLength) !== asset.sizeBytes) {
      throw new BadRequestError('Uploaded file size does not match the declared size.');
    }
    const prefix = await s3.readPrefix(asset.storageKey, 32);
    const kind = sniffMediaKind(prefix);
    if (!kind || kind !== asset.kind) {
      throw new BadRequestError('Uploaded file content does not match the declared media type.');
    }

    const updated = await prisma.mediaAsset.update({
      where: { id: asset.id },
      data: {
        status: 'UPLOADED',
        checksum: input.checksum ?? null,
        width: input.width ?? null,
        height: input.height ?? null,
        durationSeconds: input.durationSeconds ?? null,
      },
    });
    return {
      id: updated.id,
      filename: updated.originalFilename,
      mimeType: updated.mimeType,
      kind: updated.kind,
      status: updated.status,
      note: 'Duration and dimensions are supplied by the client until server-side FFprobe processing runs in the worker.',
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
        downloadUrl: a.status === 'UPLOADED' ? await s3.presignGet(a.storageKey, 300) : null,
      })),
    );
  }

  async downloadUrl(auth: AuthContext, id: string) {
    this.requireStorage();
    const asset = await prisma.mediaAsset.findFirst({ where: { id, workspaceId: auth.workspace.id, deletedAt: null } });
    if (!asset) throw new NotFoundError('Media not found.');
    assertClientAccess(auth, asset.clientId);
    return { url: await s3.presignGet(asset.storageKey, 300), expiresIn: 300 };
  }

  async remove(auth: AuthContext, id: string) {
    const asset = await prisma.mediaAsset.findFirst({ where: { id, workspaceId: auth.workspace.id, deletedAt: null } });
    if (!asset) throw new NotFoundError('Media not found.');
    assertClientAccess(auth, asset.clientId);
    await prisma.mediaAsset.update({ where: { id }, data: { deletedAt: new Date() } });
    if (s3.isConfigured()) await s3.delete(asset.storageKey).catch(() => undefined);
    return { ok: true };
  }
}

export const mediaService = new MediaService();
