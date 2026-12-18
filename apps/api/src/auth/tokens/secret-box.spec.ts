import { decrypt, encrypt } from './secret-box.js';

const key = Buffer.alloc(32, 1);
const otherKey = Buffer.alloc(32, 2);
const secret = 'JBSWY3DPEHPK3PXP';

/** Replace one character of a base64url part with a different one. */
function flipChar(part: string, index = 0): string {
  const chars = part.split('');
  chars[index] = chars[index] === 'A' ? 'B' : 'A';
  return chars.join('');
}

/** Rebuild a payload with one of its three parts changed. */
function withPart(
  payload: string,
  position: 0 | 1 | 2,
  change: (part: string) => string,
): string {
  const [version, rest] = [
    payload.slice(0, payload.indexOf(':')),
    payload.slice(payload.indexOf(':') + 1),
  ];
  const parts = rest.split('.');
  parts[position] = change(parts[position]);
  return `${version}:${parts.join('.')}`;
}

describe('secret-box', () => {
  describe('round trip', () => {
    it.each([
      ['a base32 secret', secret],
      ['an empty string', ''],
      ['non-ASCII text', 'пароль-密码-🔐'],
      ['a long string', 'x'.repeat(10_000)],
    ])('decrypts what it encrypted: %s', (_name, plaintext) => {
      expect(decrypt(encrypt(plaintext, key), key)).toBe(plaintext);
    });
  });

  describe('format', () => {
    it('starts with the v1 prefix and has three base64url parts', () => {
      expect(encrypt(secret, key)).toMatch(/^v1:[\w-]+\.[\w-]+\.[\w-]*$/);
    });

    it('uses a 12-byte IV and a 16-byte tag', () => {
      const [iv, tag] = encrypt(secret, key).slice(3).split('.');

      expect(Buffer.from(iv, 'base64url')).toHaveLength(12);
      expect(Buffer.from(tag, 'base64url')).toHaveLength(16);
    });

    it('does not contain the plaintext', () => {
      expect(encrypt(secret, key)).not.toContain(secret);
    });
  });

  describe('random IV', () => {
    it('gives a different payload for the same input every time', () => {
      const first = encrypt(secret, key);
      const second = encrypt(secret, key);

      expect(first).not.toBe(second);
      expect(decrypt(first, key)).toBe(secret);
      expect(decrypt(second, key)).toBe(secret);
    });
  });

  describe('tampering', () => {
    it('throws when the ciphertext is changed', () => {
      const payload = encrypt(secret, key);

      expect(() => decrypt(withPart(payload, 2, flipChar), key)).toThrow();
    });

    it('throws when the tag is changed', () => {
      const payload = encrypt(secret, key);

      expect(() => decrypt(withPart(payload, 1, flipChar), key)).toThrow();
    });

    it('throws when the IV is changed', () => {
      const payload = encrypt(secret, key);

      expect(() => decrypt(withPart(payload, 0, flipChar), key)).toThrow();
    });

    it('throws when the tag is truncated', () => {
      const payload = encrypt(secret, key);
      // 8 bytes instead of 16: Node would accept it without authTagLength
      const truncated = withPart(payload, 1, (tag) =>
        Buffer.from(tag, 'base64url').subarray(0, 8).toString('base64url'),
      );

      expect(() => decrypt(truncated, key)).toThrow();
    });

    it('throws when the ciphertext is cut off', () => {
      const payload = encrypt(secret, key);
      const cut = withPart(payload, 2, (ct) => ct.slice(0, -2));

      expect(() => decrypt(cut, key)).toThrow();
    });
  });

  describe('key', () => {
    it('throws when decrypting with a different key', () => {
      expect(() => decrypt(encrypt(secret, key), otherKey)).toThrow();
    });

    it.each([0, 16, 31, 33, 64])('rejects a %i-byte key', (size) => {
      const bad = Buffer.alloc(size, 1);

      expect(() => encrypt(secret, bad)).toThrow();
      expect(() => decrypt(encrypt(secret, key), bad)).toThrow();
    });
  });

  describe('malformed input', () => {
    it.each([
      ['an empty string', ''],
      ['no prefix or parts', 'garbage'],
      ['only the prefix', 'v1:'],
      ['two parts', 'v1:AAAA.BBBB'],
      ['four parts', 'v1:AAAA.BBBB.CCCC.DDDD'],
      ['an unknown version', 'v2:AAAA.BBBB.CCCC'],
      ['no version prefix', 'AAAA.BBBB.CCCC'],
    ])('throws for %s', (_name, payload) => {
      expect(() => decrypt(payload, key)).toThrow();
    });

    it('rejects an unknown version even when the rest is valid', () => {
      const payload = encrypt(secret, key).replace(/^v1:/, 'v2:');

      expect(() => decrypt(payload, key)).toThrow();
    });
  });

  describe('error messages', () => {
    it('do not contain the plaintext, the key or the payload', () => {
      const payload = encrypt(secret, key);
      const tampered = withPart(payload, 2, flipChar);
      let message = '';

      try {
        decrypt(tampered, otherKey);
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).not.toBe('');
      expect(message).not.toContain(secret);
      expect(message).not.toContain(key.toString('base64'));
      expect(message).not.toContain(otherKey.toString('base64'));
      expect(message).not.toContain(tampered);
    });

    it('are the same for a wrong key and for tampered data', () => {
      const payload = encrypt(secret, key);
      const messageOf = (run: () => unknown) => {
        try {
          run();
        } catch (error) {
          return (error as Error).message;
        }
        return '';
      };

      const wrongKey = messageOf(() => decrypt(payload, otherKey));
      const tampered = messageOf(() =>
        decrypt(withPart(payload, 2, flipChar), key),
      );

      expect(wrongKey).not.toBe('');
      expect(wrongKey).toBe(tampered);
    });
  });
});
