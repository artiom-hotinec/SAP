import type { RangeSummaryDto } from '@/shared/api';
import { UiIconHeart } from '@/shared/ui/icons/ui-icon-heart';
import { UiIconMovement } from '@/shared/ui/icons/ui-icon-movement';
import { UiIconO2 } from '@/shared/ui/icons/ui-icon-o2';
import { UiIconSnoring } from '@/shared/ui/icons/ui-icon-snoring';
import { MetricCard } from './metric-card';
import { SessionHoursCard } from './session-hours-card';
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

const ICON: Record<RangeMetricKey, React.ReactNode> = {
  bloodOxygenPct: <UiIconO2 />,
  heartRateBpm: <UiIconHeart />,
  snoringMinutes: <UiIconSnoring />,
  movementCount: <UiIconMovement />,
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
    <div className="grid grid-cols-3 items-start gap-4">
      <SessionHoursCard
        header={
          <p className="pl-1 text-grey-700">
            <span className="text-h2">
              {avgHours === null ? '--' : `${avgHours.toFixed(1)} h`}
            </span>
            <span className="ml-2 text-body-md">
              average ({summary.sessions.length} of {summary.requested}{' '}
              sessions)
            </span>
          </p>
        }
      >
        <SessionHoursRings summary={summary} />
      </SessionHoursCard>
      <div className="col-span-2 grid grid-cols-2 gap-4">
        {RANGE_METRICS.map((m) => {
          const avg = averages[m.key];
          return (
            <MetricCard
              key={m.key}
              title={m.title}
              icon={ICON[m.key]}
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
