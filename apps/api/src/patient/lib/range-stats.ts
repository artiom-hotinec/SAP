import { KamMetric, MetricStatus, metricStatus } from './kam-status.js';

/** Sessions with fewer usage hours than this get a red ring (placeholder). */
export const MIN_USAGE_HOURS = 4;

export interface RangeSessionInput {
  id: string;
  startedAt: Date;
  endedAt: Date;
  usageHours: number;
  bloodOxygenPct: number | null;
  heartRateBpm: number | null;
  snoringMinutes: number | null;
  movementCount: number | null;
}

export type RangeSession = RangeSessionInput & { lowUsage: boolean };

export interface RangeAverages {
  usageHours: number | null;
  bloodOxygenPct: number | null;
  heartRateBpm: number | null;
  snoringMinutes: number | null;
  movementCount: number | null;
}

export interface RangeStats {
  requested: number;
  sessions: RangeSession[];
  averages: RangeAverages;
  statuses: Record<KamMetric, MetricStatus | null>;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Mean of the non-null values, rounded to one decimal; null if there are none. */
function average(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  if (present.length === 0) return null;
  return round1(present.reduce((a, b) => a + b, 0) / present.length);
}

/**
 * Per-session values, averages and statuses for the 7 / 30 session tabs.
 * `newestFirst` holds the sessions that exist (at most `requested`); the
 * result lists them oldest first so charts read left to right.
 */
export function buildRangeStats(
  newestFirst: RangeSessionInput[],
  requested: number,
): RangeStats {
  const sessions = [...newestFirst].reverse().map((s) => ({
    ...s,
    lowUsage: s.usageHours < MIN_USAGE_HOURS,
  }));
  const averages: RangeAverages = {
    usageHours: average(sessions.map((s) => s.usageHours)),
    bloodOxygenPct: average(sessions.map((s) => s.bloodOxygenPct)),
    heartRateBpm: average(sessions.map((s) => s.heartRateBpm)),
    snoringMinutes: average(sessions.map((s) => s.snoringMinutes)),
    movementCount: average(sessions.map((s) => s.movementCount)),
  };
  return {
    requested,
    sessions,
    averages,
    statuses: {
      bloodOxygen: metricStatus('bloodOxygen', averages.bloodOxygenPct),
      heartRate: metricStatus('heartRate', averages.heartRateBpm),
      snoring: metricStatus('snoring', averages.snoringMinutes),
      movement: metricStatus('movement', averages.movementCount),
    },
  };
}
