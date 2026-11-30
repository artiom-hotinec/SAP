export enum MetricStatus {
  NORMAL = 'NORMAL',
  CONCERNING = 'CONCERNING',
}

export type KamMetric = 'bloodOxygen' | 'heartRate' | 'snoring' | 'movement';

/**
 * Per-metric thresholds for the Normal / Concerning status (placeholders until
 * clinical sign-off). A value within [min, max] (bounds inclusive; a missing
 * bound is unlimited) is NORMAL, otherwise CONCERNING.
 *
 * - bloodOxygen: SpO2 %, average of the session; below 90 is concerning
 * - heartRate: bpm, average of the session; outside 50-100 is concerning
 * - snoring: total minutes; above 60 is concerning
 * - movement: total movement events; above 100 is concerning
 */
export const KAM_THRESHOLDS: Record<KamMetric, { min?: number; max?: number }> =
  {
    bloodOxygen: { min: 90 },
    heartRate: { min: 50, max: 100 },
    snoring: { max: 60 },
    movement: { max: 100 },
  };

/** Status of a metric value; `null` when the session has no value for it. */
export function metricStatus(
  metric: KamMetric,
  value: number | null,
): MetricStatus | null {
  if (value === null) return null;
  const { min, max } = KAM_THRESHOLDS[metric];
  if (min !== undefined && value < min) return MetricStatus.CONCERNING;
  if (max !== undefined && value > max) return MetricStatus.CONCERNING;
  return MetricStatus.NORMAL;
}
