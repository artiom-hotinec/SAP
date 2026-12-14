import type { Request } from 'express';
import { readCookie } from './read-cookie.js';

const reqWith = (cookies: unknown) => ({ cookies }) as unknown as Request;

describe('readCookie', () => {
  it('returns a string cookie as is', () => {
    expect(readCookie(reqWith({ a: 'value' }), 'a')).toBe('value');
  });

  it('returns undefined for a missing cookie', () => {
    expect(readCookie(reqWith({}), 'a')).toBeUndefined();
  });

  it('returns undefined for an empty value', () => {
    expect(readCookie(reqWith({ a: '' }), 'a')).toBeUndefined();
  });

  it('returns undefined for a parsed JSON cookie (j:...)', () => {
    expect(readCookie(reqWith({ a: { x: 1 } }), 'a')).toBeUndefined();
  });

  it('does not throw when cookie-parser is not installed', () => {
    expect(readCookie(reqWith(undefined), 'a')).toBeUndefined();
  });
});
