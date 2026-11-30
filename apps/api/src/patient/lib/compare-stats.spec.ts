import { buildComparison } from './compare-stats.js';
import { RangeAverages } from './range-stats.js';

const averages = (over: Partial<RangeAverages> = {}): RangeAverages => ({
  usageHours: 7,
  bloodOxygenPct: 94,
  heartRateBpm: 62,
  snoringMinutes: 90,
  movementCount: 20,
  ...over,
});

describe('buildComparison', () => {
  it('pairs KAM averages with sleep-study values', () => {
    const r = buildComparison(averages(), {
      sleepStudyBloodOxygenPct: 90,
      sleepStudyHeartRateBpm: 56,
      sleepStudySnoringHours: 3,
    });
    expect(r.hasSleepStudy).toBe(true);
    expect(r.bloodOxygen).toEqual({ kam: 94, sleepStudy: 90 });
    expect(r.heartRate).toEqual({ kam: 62, sleepStudy: 56 });
  });

  it('converts KAM snoring minutes to hours (1 decimal)', () => {
    const r = buildComparison(averages({ snoringMinutes: 100 }), {
      sleepStudyBloodOxygenPct: null,
      sleepStudyHeartRateBpm: null,
      sleepStudySnoringHours: 3,
    });
    expect(r.snoringHours).toEqual({ kam: 1.7, sleepStudy: 3 });
  });

  it('returns null sleep-study values without clinical info', () => {
    const r = buildComparison(averages(), null);
    expect(r.hasSleepStudy).toBe(false);
    expect(r.bloodOxygen).toEqual({ kam: 94, sleepStudy: null });
    expect(r.heartRate.sleepStudy).toBeNull();
    expect(r.snoringHours).toEqual({ kam: 1.5, sleepStudy: null });
  });

  it('keeps null KAM averages null (no NaN)', () => {
    const r = buildComparison(averages({ snoringMinutes: null }), null);
    expect(r.snoringHours.kam).toBeNull();
  });

  it('hasSleepStudy is true if any value is present', () => {
    const r = buildComparison(averages(), {
      sleepStudyBloodOxygenPct: null,
      sleepStudyHeartRateBpm: 56,
      sleepStudySnoringHours: null,
    });
    expect(r.hasSleepStudy).toBe(true);
  });
});
