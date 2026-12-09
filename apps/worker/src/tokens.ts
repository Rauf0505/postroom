import { TokenCipher } from '@postroom/integrations';
import type { OauthCredential } from '@postroom/database';

let cipher: TokenCipher | null = null;

export function tokenCipher(): TokenCipher {
  if (!cipher) cipher = TokenCipher.fromEnv(process.env);
  return cipher;
}

export interface DecryptedTokens {
  accessToken: string;
  refreshToken?: string;
  scopes: string[];
}

export function decryptCredential(cred: OauthCredential): DecryptedTokens {
  const c = tokenCipher();
  return {
    accessToken: c.decrypt({
      ciphertext: cred.accessTokenEnc,
      iv: cred.accessTokenIv,
      tag: cred.accessTokenTag,
      keyVersion: cred.keyVersion,
    }),
    refreshToken:
      cred.refreshTokenEnc && cred.refreshTokenIv && cred.refreshTokenTag
        ? c.decrypt({
            ciphertext: cred.refreshTokenEnc,
            iv: cred.refreshTokenIv,
            tag: cred.refreshTokenTag,
            keyVersion: cred.keyVersion,
          })
        : undefined,
    scopes: cred.scopes,
  };
}

export function encryptTokens(tokens: { accessToken: string; refreshToken?: string }) {
  const c = tokenCipher();
  const access = c.encrypt(tokens.accessToken);
  const refresh = tokens.refreshToken ? c.encrypt(tokens.refreshToken) : null;
  return {
    accessTokenEnc: access.ciphertext,
    accessTokenIv: access.iv,
    accessTokenTag: access.tag,
    refreshTokenEnc: refresh?.ciphertext ?? null,
    refreshTokenIv: refresh?.iv ?? null,
    refreshTokenTag: refresh?.tag ?? null,
    keyVersion: access.keyVersion,
  };
}
