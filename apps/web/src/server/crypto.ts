import { createHash, randomBytes, randomInt } from 'node:crypto';
import { TokenCipher, EncryptedValue } from '@postroom/integrations';

export type { EncryptedValue };

/**
 * Hashing/random helpers plus AES-256-GCM token encryption. The cipher lives in
 * @postroom/integrations so the worker shares the exact same key format.
 * The key is read lazily so `next build` never requires runtime secrets.
 */
export class CryptoService {
  private cipher: TokenCipher | null = null;

  private getCipher(): TokenCipher {
    if (!this.cipher) this.cipher = TokenCipher.fromEnv(process.env);
    return this.cipher;
  }

  get currentKeyVersion(): number {
    return this.getCipher().keyVersion;
  }

  encrypt(plaintext: string): EncryptedValue {
    return this.getCipher().encrypt(plaintext);
  }

  decrypt(value: EncryptedValue): string {
    return this.getCipher().decrypt(value);
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  randomHex(bytes = 16): string {
    return randomBytes(bytes).toString('hex');
  }

  /** Cryptographically random numeric code (leading zeros preserved). */
  randomDigits(length = 6): string {
    let code = '';
    while (code.length < length) code += randomInt(0, 10).toString();
    return code;
  }

  pkceVerifier(): string {
    return randomBytes(48).toString('base64url');
  }
}

export const crypto = new CryptoService();
