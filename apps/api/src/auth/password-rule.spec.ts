import { BadRequestException } from '@nestjs/common';
import { assertValidPassword, MIN_PASSWORD_LENGTH } from './password-rule.js';

const bodyOf = (password: unknown) => {
  try {
    assertValidPassword(password);
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return (e as BadRequestException).getResponse();
  }
  return undefined;
};

describe('assertValidPassword', () => {
  it('requires at least 8 characters', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
  });

  describe('accepts', () => {
    it.each([
      ['exactly 8 characters', '12345678'],
      ['a long password', 'a'.repeat(200)],
      ['8 spaces (whitespace counts, nothing is trimmed)', ' '.repeat(8)],
      ['non-ASCII characters', 'пароль-пароль'],
    ])('%s', (_name, password) => {
      expect(() => assertValidPassword(password)).not.toThrow();
    });
  });

  describe('rejects a string under 8 characters with password-too-short', () => {
    it.each([
      ['an empty string', ''],
      ['1 character', '1'],
      ['7 characters', '1234567'],
      ['7 characters with a trailing space', '123456 '],
    ])('%s', (_name, password) => {
      expect(bodyOf(password)).toEqual({ type: 'password-too-short' });
    });
  });

  describe('rejects a non-string with password-not-a-string', () => {
    it.each([
      ['undefined', undefined],
      ['null', null],
      ['a number', 12345678],
      ['a boolean', true],
      ['an object', { length: 20 }],
      ['an array of characters', ['1', '2', '3', '4', '5', '6', '7', '8']],
    ])('%s', (_name, password) => {
      expect(bodyOf(password)).toEqual({ type: 'password-not-a-string' });
    });

    it('never reports a too-short password for a non-string', () => {
      // `{ length: 3 }` and `[]` have a numeric length under 8: the type
      // check has to run before the length check.
      expect(bodyOf({ length: 3 })).toEqual({ type: 'password-not-a-string' });
      expect(bodyOf([])).toEqual({ type: 'password-not-a-string' });
    });
  });

  it('narrows the type to string for the caller', () => {
    const input = 'long-enough-password';

    assertValidPassword(input);

    expect(input.length).toBe(20);
  });
});
