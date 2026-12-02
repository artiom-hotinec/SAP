import { KAM_THRESHOLDS, metricStatus, MetricStatus } from './kam-status.js';

describe('metricStatus', () => {
  it('returns null for a missing value', () => {
    expect(metricStatus('bloodOxygen', null)).toBeNull();
  });

  it('blood oxygen: below the minimum is concerning', () => {
    const min = KAM_THRESHOLDS.bloodOxygen.min!;
    expect(metricStatus('bloodOxygen', min)).toBe(MetricStatus.NORMAL);
    expect(metricStatus('bloodOxygen', min - 0.1)).toBe(
      MetricStatus.CONCERNING,
    );
  });

  it('heart rate: outside the range is concerning', () => {
    const { min, max } = KAM_THRESHOLDS.heartRate;
    expect(metricStatus('heartRate', min!)).toBe(MetricStatus.NORMAL);
    expect(metricStatus('heartRate', max!)).toBe(MetricStatus.NORMAL);
    expect(metricStatus('heartRate', min! - 1)).toBe(MetricStatus.CONCERNING);
    expect(metricStatus('heartRate', max! + 1)).toBe(MetricStatus.CONCERNING);
  });

  it('snoring and movement: above the maximum is concerning', () => {
    for (const m of ['snoring', 'movement'] as const) {
      const max = KAM_THRESHOLDS[m].max!;
      expect(metricStatus(m, 0)).toBe(MetricStatus.NORMAL);
      expect(metricStatus(m, max)).toBe(MetricStatus.NORMAL);
      expect(metricStatus(m, max + 1)).toBe(MetricStatus.CONCERNING);
    }
  });
});
