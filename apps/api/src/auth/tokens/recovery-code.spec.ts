import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from './recovery-code.js';

const FORMAT = /^[a-z0-9]{5}-[a-z0-9]{5}$/;

describe('generateRecoveryCodes', () => {
  it('returns 10 codes by default', () => {
    expect(generateRecoveryCodes()).toHaveLength(10);
  });

  it('returns the requested number of codes', () => {
    expect(generateRecoveryCodes(3)).toHaveLength(3);
    expect(generateRecoveryCodes(25)).toHaveLength(25);
  });

  it('returns nothing for 0', () => {
    expect(generateRecoveryCodes(0)).toEqual([]);
  });

  it('uses the xxxxx-xxxxx format with lowercase letters and digits', () => {
    generateRecoveryCodes(200).forEach((code) => expect(code).toMatch(FORMAT));
  });

  it('never repeats a code within one set', () => {
    const codes = generateRecoveryCodes(500);

    expect(new Set(codes).size).toBe(500);
  });

  it('returns different codes on every call', () => {
    const first = generateRecoveryCodes(10);
    const second = generateRecoveryCodes(10);

    expect(second.filter((code) => first.includes(code))).toEqual([]);
  });

  it('uses the whole alphabet, not a subset', () => {
    const seen = new Set(
      generateRecoveryCodes(500).flatMap((code) =>
        code.replace('-', '').split(''),
      ),
    );

    expect(seen.size).toBe(36);
  });
});

describe('normalizeRecoveryCode', () => {
  it.each([
    ['k3x9a-7pq2m', 'k3x9a7pq2m'],
    ['K3X9A-7PQ2M', 'k3x9a7pq2m'],
    ['k3x9a 7pq2m', 'k3x9a7pq2m'],
    ['  K3X9A - 7pq2m  ', 'k3x9a7pq2m'],
    ['k3x9a7pq2m', 'k3x9a7pq2m'],
    ['k3x9a\t7pq2m\n', 'k3x9a7pq2m'],
    ['', ''],
  ])('turns %j into %j', (input, expected) => {
    expect(normalizeRecoveryCode(input)).toBe(expected);
  });
});

describe('hashRecoveryCode', () => {
  it('is the SHA-256 hex of the normalized code', () => {
    expect(hashRecoveryCode('K3X9A-7pq2m')).toBe(
      createHash('sha256').update('k3x9a7pq2m').digest('hex'),
    );
  });

  it('is the same for every way of typing the code', () => {
    const expected = hashRecoveryCode('k3x9a-7pq2m');

    expect(hashRecoveryCode('K3X9A-7PQ2M')).toBe(expected);
    expect(hashRecoveryCode('k3x9a 7pq2m')).toBe(expected);
    expect(hashRecoveryCode(' k3x9a7pq2m ')).toBe(expected);
  });

  it('differs for different codes', () => {
    expect(hashRecoveryCode('k3x9a-7pq2m')).not.toBe(
      hashRecoveryCode('k3x9a-7pq2n'),
    );
  });

  it('does not contain the code', () => {
    expect(hashRecoveryCode('k3x9a-7pq2m')).toMatch(/^[0-9a-f]{64}$/);
  });
});
