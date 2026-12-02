import { RangeAverages } from './range-stats.js';

export interface SleepStudyValues {
  sleepStudyBloodOxygenPct: number | null;
  sleepStudyHeartRateBpm: number | null;
  sleepStudySnoringHours: number | null;
}

export interface MetricPair {
  kam: number | null;
  sleepStudy: number | null;
}

export interface Comparison {
  hasSleepStudy: boolean;
  bloodOxygen: MetricPair;
  heartRate: MetricPair;
  /** Both sides in hours (KAM minutes are converted). */
  snoringHours: MetricPair;
}

/** KAM 7-session averages next to the sleep-study values. */
export function buildComparison(
  averages: RangeAverages,
  sleepStudy: SleepStudyValues | null,
): Comparison {
  const bloodOxygen = sleepStudy?.sleepStudyBloodOxygenPct ?? null;
  const heartRate = sleepStudy?.sleepStudyHeartRateBpm ?? null;
  const snoring = sleepStudy?.sleepStudySnoringHours ?? null;
  return {
    hasSleepStudy: [bloodOxygen, heartRate, snoring].some((v) => v !== null),
    bloodOxygen: { kam: averages.bloodOxygenPct, sleepStudy: bloodOxygen },
    heartRate: { kam: averages.heartRateBpm, sleepStudy: heartRate },
    snoringHours: {
      kam:
        averages.snoringMinutes === null
          ? null
          : Math.round((averages.snoringMinutes / 60) * 10) / 10,
      sleepStudy: snoring,
    },
  };
}
