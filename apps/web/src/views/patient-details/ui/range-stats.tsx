import type { RangeSummaryDto } from '@/shared/api';
import { MetricCard } from './metric-card';
import {
  MetricSessionBars,
  RANGE_METRICS,
  SessionHoursRings,
  type RangeMetricKey,
} from './range-session-charts';

const INFO: Record<RangeMetricKey, string> = {
  bloodOxygenPct: 'Average blood oxygen saturation per session',
  heartRateBpm: 'Average heart rate per session',
  snoringMinutes: 'Total time snoring per session',
  movementCount: 'Number of movements per session',
};

const STATUS_KEY = {
  bloodOxygenPct: 'bloodOxygen',
  heartRateBpm: 'heartRate',
  snoringMinutes: 'snoring',
  movementCount: 'movement',
} as const;

/** 7 / 30 sessions tabs: hours rings plus a card per metric with its average, status and one bar per session. */
export function RangeStats({ summary }: { summary: RangeSummaryDto }) {
  const { averages, statuses } = summary;
  const avgHours = averages.usageHours;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_2fr] items-start gap-4">
      <section
        aria-label="Session Hours"
        className="flex flex-col gap-3 rounded-lg bg-white p-4"
      >
        <h3 className="text-body-md font-bold text-blue-300">Session Hours</h3>
        <p className="text-body-sm text-grey-600">
          Average hours:{' '}
          <span className="text-body-lg font-bold text-grey-800">
            {avgHours === null ? '--' : `${avgHours.toFixed(1)} h`}
          </span>
          <span className="ml-2">
            ({summary.sessions.length} of {summary.requested} sessions)
          </span>
        </p>
        <SessionHoursRings summary={summary} />
      </section>
      <div className="grid grid-cols-2 gap-4">
        {RANGE_METRICS.map((m) => {
          const avg = averages[m.key];
          return (
            <MetricCard
              key={m.key}
              title={m.title}
              info={INFO[m.key]}
              value={avg === null ? '--' : `${Math.round(avg)}${m.valueUnit}`}
              caption={m.caption}
              status={statuses[STATUS_KEY[m.key]]}
            >
              <MetricSessionBars
                summary={summary}
                metric={m.key}
                orientation={
                  summary.requested === 7 ? 'vertical' : 'horizontal'
                }
              />
            </MetricCard>
          );
        })}
      </div>
    </div>
  );
}
