import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const VERSION = 'v1';

function assertKey(key: Buffer): void {
  if (key.length !== KEY_BYTES) {
    throw new Error('Invalid encryption key');
  }
}

export function encrypt(plaintext: string, key: Buffer): string {
  assertKey(key);

  const iv = randomBytes(IV_BYTES);

  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: TAG_BYTES,
  });

  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag(); // only valid after final()

  return `${VERSION}:${[iv, tag, ciphertext]
    .map((part) => part.toString('base64url'))
    .join('.')}`;
}

export function decrypt(payload: string, key: Buffer): string {
  assertKey(key);

  try {
    const separator = payload.indexOf(':');
    if (payload.slice(0, separator) !== VERSION) {
      throw new Error('unknown version');
    }

    const parts = payload.slice(separator + 1).split('.');
    if (parts.length !== 3) {
      throw new Error('bad format');
    }

    const [iv, tag, ciphertext] = parts.map((part) =>
      Buffer.from(part, 'base64url'),
    );
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
      throw new Error('bad iv or tag length');
    }

    const decipher = createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAuthTag(tag);

    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(), // throws here if the tag does not match
    ]).toString('utf8');
  } catch {
    throw new Error('Cannot decrypt secret');
  }
}
