import { createHmac } from 'node:crypto';
import { ImageKitClient } from './imagekit';

const key = 'private_test_key';
const client = new ImageKitClient({
  publicKey: 'public_test_key',
  privateKey: key,
  urlEndpoint: 'https://ik.imagekit.io/example/',
  uploadUrl: 'https://upload.imagekit.io/api/v1/files/upload',
  apiUrl: 'https://api.imagekit.io',
});

describe('ImageKitClient', () => {
  it('creates server-side HMAC-SHA1 upload authentication', () => {
    const ticket = client.createUploadTicket({ fileName: 'My Poster Photo.jpg', folder: '/ws/x/clients/y' });
    expect(ticket.token).toMatch(/^[0-9a-f-]{36}$/i);
    expect(ticket.expire).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 600);
    expect(ticket.expire).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(ticket.signature).toBe(createHmac('sha1', key).update(`${ticket.token}${ticket.expire}`).digest('hex'));
    expect(ticket.fields.publicKey).toBe('public_test_key');
    expect(ticket.fields.folder).toBe('/ws/x/clients/y');
    expect(ticket.fields.isPrivateFile).toBe('true');
    expect(ticket.fileName).not.toContain(' ');
  });

  it('creates short-lived HMAC-SHA1 signed URLs without exposing the private key', () => {
    const url = client.signedUrl('https://ik.imagekit.io/example/folder/photo.jpg?v=1', 300);
    const u = new URL(url);
    expect(u.searchParams.has('ik-s')).toBe(true);
    expect(u.searchParams.has('ik-t')).toBe(true);
    expect(url).not.toContain(key);
    expect(url).toContain('v=1');
  });

  it('reports unconfigured deployments without inventing storage', () => {
    const empty = new ImageKitClient({ publicKey: '', privateKey: '', urlEndpoint: '' });
    expect(empty.isConfigured()).toBe(false);
    expect(() => empty.createUploadTicket({ fileName: 'x.jpg', folder: '/x' })).toThrow('not configured');
  });
});
