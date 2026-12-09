import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface EncryptedValue {
  ciphertext: string;
  iv: string;
  tag: string;
  keyVersion: number;
}

/**
 * AES-256-GCM token encryption with versioned keys. Used by the API and the
 * worker so both read the same format. Keys are base64-encoded 32-byte values
 * supplied via environment/secret manager only.
 */
export class TokenCipher {
  private readonly keys: Map<number, Buffer>;

  constructor(
    keys: Map<number, Buffer>,
    private readonly currentVersion: number,
  ) {
    if (!keys.get(currentVersion)) throw new Error('Current encryption key version is missing.');
    this.keys = keys;
  }

  static fromEnv(env: { [key: string]: string | undefined }): TokenCipher {
    const current = env.TOKEN_ENCRYPTION_KEY;
    if (!current) throw new Error('TOKEN_ENCRYPTION_KEY is required.');
    const keys = new Map<number, Buffer>();
    const version = Number(env.TOKEN_ENCRYPTION_KEY_VERSION ?? 1);
    const key = Buffer.from(current, 'base64');
    if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes of base64.');
    keys.set(version, key);
    if (env.TOKEN_ENCRYPTION_KEY_PREVIOUS) {
      const prev = Buffer.from(env.TOKEN_ENCRYPTION_KEY_PREVIOUS, 'base64');
      const prevVersion = Number(env.TOKEN_ENCRYPTION_KEY_PREVIOUS_VERSION ?? version - 1);
      if (prev.length === 32) keys.set(prevVersion, prev);
    }
    return new TokenCipher(keys, version);
  }

  get keyVersion(): number {
    return this.currentVersion;
  }

  encrypt(plaintext: string): EncryptedValue {
    const key = this.keys.get(this.currentVersion)!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return {
      ciphertext: ct.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      keyVersion: this.currentVersion,
    };
  }

  decrypt(value: EncryptedValue): string {
    const key = this.keys.get(value.keyVersion);
    if (!key) throw new Error(`No encryption key for version ${value.keyVersion}.`);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(value.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]).toString('utf8');
  }
}
