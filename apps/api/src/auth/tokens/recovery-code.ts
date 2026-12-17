import { randomInt } from 'node:crypto';
import { hashToken } from './token.helper.js';

/** "K3X9A-7pq2m" and "k3x9a 7pq2m" both become "k3x9a7pq2m". */
export function normalizeRecoveryCode(input: string): string {
  return input.toLowerCase().replace(/[\s-]/g, '');
}

/** The value stored in `RecoveryCode.codeHash`. */
export function hashRecoveryCode(code: string): string {
  return hashToken(normalizeRecoveryCode(code));
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const GROUP_LENGTH = 5;

function randomGroup(): string {
  let out = '';
  for (let i = 0; i < GROUP_LENGTH; i++) {
    out += ALPHABET[randomInt(ALPHABET.length)];
  }
  return out;
}

/** `count` unique codes like "k3x9a-7pq2m" (10 random characters each). */
export function generateRecoveryCodes(count = 10): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    codes.add(`${randomGroup()}-${randomGroup()}`);
  }
  return [...codes];
}
