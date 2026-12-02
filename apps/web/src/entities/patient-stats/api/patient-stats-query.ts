import { useQuery } from '@tanstack/react-query';
import { patientControllerGetStats } from '@/shared/api';
import type {
  ErrorType,
  PatientStatsDto,
  PatientStatsRange,
} from '@/shared/api';

export const patientStatsQueryKey = (
  patientId: string,
  range: PatientStatsRange,
) => ['patient-stats', patientId, range] as const;

/** `GET /patients/:id/stats?range=…`. */
export function usePatientStatsQuery(
  patientId: string,
  range: PatientStatsRange = 'last',
  enabled = true,
) {
  return useQuery<PatientStatsDto, ErrorType<unknown>>({
    queryKey: patientStatsQueryKey(patientId, range),
    enabled,
    // One retry (not the default 3 with backoff) so the error state with Retry shows within seconds.
    retry: 1,
    retryDelay: 1000,
    // Each range has its own key; a minute of freshness keeps tab switches from refetching.
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      patientControllerGetStats(patientId, { range }, { signal }),
  });
}
