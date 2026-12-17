import { describe, expect, it } from 'vitest';
import { userTracker } from './user-tracker.js';

describe('userTracker', () => {
  it('keys the bucket by the session user id', () => {
    expect(userTracker({ session: { id: 'u1' }, ip: '10.0.0.1' })).toBe(
      'user:u1',
    );
  });

  it('gives the same key for one user whatever the client address', () => {
    expect(userTracker({ session: { id: 'u1' }, ip: '10.0.0.1' })).toBe(
      userTracker({ session: { id: 'u1' }, ip: '10.0.0.2' }),
    );
  });

  it('gives different keys to different users on the same address', () => {
    expect(userTracker({ session: { id: 'u1' }, ip: '10.0.0.1' })).not.toBe(
      userTracker({ session: { id: 'u2' }, ip: '10.0.0.1' }),
    );
  });

  it('falls back to the client address without a session', () => {
    expect(userTracker({ ip: '10.0.0.1' })).toBe('ip:10.0.0.1');
    expect(userTracker({ session: undefined, ip: '10.0.0.1' })).toBe(
      'ip:10.0.0.1',
    );
  });

  it('falls back to "unknown" without a session and without an address', () => {
    expect(userTracker({})).toBe('ip:unknown');
  });

  it.each([
    ['an empty id', ''],
    ['a number', 123],
    ['null', null],
    ['an object', {}],
  ])('falls back to the client address when the id is %s', (_name, id) => {
    expect(userTracker({ session: { id }, ip: '10.0.0.1' })).toBe(
      'ip:10.0.0.1',
    );
  });

  it('never collides with the email or address keys of other trackers', () => {
    expect(userTracker({ session: { id: 'email:a@b.c' } })).toBe(
      'user:email:a@b.c',
    );
  });
});
