import {
  MIN_USAGE_HOURS,
  buildRangeStats,
  RangeSessionInput,
} from './range-stats.js';
import { MetricStatus } from './kam-status.js';

const session = (
  i: number,
  over: Partial<RangeSessionInput> = {},
): RangeSessionInput => ({
  id: `s${i}`,
  startedAt: new Date(Date.UTC(2026, 10, i + 1, 22)),
  endedAt: new Date(Date.UTC(2026, 10, i + 2, 6)),
  usageHours: 8,
  bloodOxygenPct: 95,
  heartRateBpm: 60,
  snoringMinutes: 10,
  movementCount: 20,
  ...over,
});

describe('buildRangeStats', () => {
  it('averages over a full range and orders sessions oldest first', () => {
    const newestFirst = [
      session(3, { usageHours: 6, bloodOxygenPct: 93 }),
      session(2, { usageHours: 8, bloodOxygenPct: 95 }),
      session(1, { usageHours: 7, bloodOxygenPct: 97 }),
    ];
    const r = buildRangeStats(newestFirst, 7);
    expect(r.requested).toBe(7);
    expect(r.sessions.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect(r.averages.usageHours).toBe(7);
    expect(r.averages.bloodOxygenPct).toBe(95);
  });

  it('handles fewer sessions than asked (3 of 7) without NaN', () => {
    const r = buildRangeStats([session(3), session(2), session(1)], 7);
    expect(r.sessions).toHaveLength(3);
    const values = Object.values(r.averages);
    expect(values.every((v) => v === null || !Number.isNaN(v))).toBe(true);
  });

  it('handles a single session', () => {
    const r = buildRangeStats([session(1, { heartRateBpm: 72 })], 30);
    expect(r.sessions).toHaveLength(1);
    expect(r.averages.heartRateBpm).toBe(72);
  });

  it('averages only over sessions that have the value', () => {
    const r = buildRangeStats(
      [
        session(2, { bloodOxygenPct: null }),
        session(1, { bloodOxygenPct: 92 }),
      ],
      7,
    );
    expect(r.averages.bloodOxygenPct).toBe(92);
  });

  it('returns null averages and statuses when no session has a value', () => {
    const r = buildRangeStats([session(1, { snoringMinutes: null })], 7);
    expect(r.averages.snoringMinutes).toBeNull();
    expect(r.statuses.snoring).toBeNull();
    const empty = buildRangeStats([], 7);
    expect(empty.sessions).toEqual([]);
    expect(empty.averages.usageHours).toBeNull();
  });

  it('flags usage below the threshold as low', () => {
    const r = buildRangeStats(
      [
        session(3, { usageHours: MIN_USAGE_HOURS }),
        session(2, { usageHours: MIN_USAGE_HOURS - 0.1 }),
        session(1, { usageHours: 0 }),
      ],
      7,
    );
    expect(r.sessions.map((s) => s.lowUsage)).toEqual([true, true, false]);
  });

  it('derives the status of each metric from its average', () => {
    const r = buildRangeStats(
      [
        session(2, { bloodOxygenPct: 80, snoringMinutes: 100 }),
        session(1, { bloodOxygenPct: 84, snoringMinutes: 80 }),
      ],
      7,
    );
    expect(r.statuses.bloodOxygen).toBe(MetricStatus.CONCERNING);
    expect(r.statuses.snoring).toBe(MetricStatus.CONCERNING);
    expect(r.statuses.heartRate).toBe(MetricStatus.NORMAL);
    expect(r.statuses.movement).toBe(MetricStatus.NORMAL);
  });

  it('rounds averages to one decimal', () => {
    const r = buildRangeStats(
      [
        session(3, { heartRateBpm: 61 }),
        session(2, { heartRateBpm: 62 }),
        session(1, { heartRateBpm: 62 }),
      ],
      7,
    );
    expect(r.averages.heartRateBpm).toBe(61.7);
  });
});
