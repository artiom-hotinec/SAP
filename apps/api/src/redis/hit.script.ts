/**
 * Fixed-window counter in one atomic step: count the hit, and start the
 * window on the first one. A key that somehow has no expiry (PTTL < 0)
 * gets one again, so a counter can never stay forever.
 *
 * KEYS[1] = the key, ARGV[1] = the window in ms.
 * Answers { hits, ms left }.
 */
export const HIT_SCRIPT = `
  local hits = redis.call('INCR', KEYS[1])
  local ttl = redis.call('PTTL', KEYS[1])
  if hits == 1 or ttl < 0 then
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
    ttl = tonumber(ARGV[1])
  end
  return { hits, ttl }
`;
