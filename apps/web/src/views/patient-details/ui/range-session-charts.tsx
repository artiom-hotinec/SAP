import type { RangeSessionDto, RangeSummaryDto } from '@/shared/api';
import { UiBarChart } from '@/shared/ui/ui-bar-chart';
import { UiHoursRing } from '@/shared/ui/ui-hours-ring';

const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});

const label = (s: RangeSessionDto) => dayFormat.format(new Date(s.startedAt));

export type RangeMetricKey =
  'bloodOxygenPct' | 'heartRateBpm' | 'snoringMinutes' | 'movementCount';

export const RANGE_METRICS: {
  key: RangeMetricKey;
  title: string;
  unit: string;
  /** Unit shown right after the headline value. */
  valueUnit: string;
  /** Text after the headline value. */
  caption: string;
}[] = [
  {
    key: 'bloodOxygenPct',
    title: 'Blood Oxygen',
    unit: '%',
    valueUnit: '%',
    caption: 'on average',
  },
  {
    key: 'heartRateBpm',
    title: 'Heart Rate',
    unit: ' bpm',
    valueUnit: '',
    caption: 'BPM on average',
  },
  {
    key: 'snoringMinutes',
    title: 'Snoring',
    unit: ' min',
    valueUnit: '',
    caption: 'minutes on average',
  },
  {
    key: 'movementCount',
    title: 'Movement',
    unit: '',
    valueUnit: '',
    caption: 'times on average',
  },
];

/** Hours rings for the sessions of a range, oldest first; red when usage is low. */
export function SessionHoursRings({ summary }: { summary: RangeSummaryDto }) {
  const { sessions } = summary;
  const lowCount = sessions.filter((s) => s.lowUsage).length;
  return (
    <div
      role="group"
      aria-label={`Hours per session, ${sessions.length} of ${summary.requested} sessions${lowCount ? `, ${lowCount} below the minimum` : ''}`}
      className="flex flex-wrap gap-3"
    >
      {sessions.map((s) => (
        <UiHoursRing
          key={s.id}
          hours={s.usageHours}
          low={s.lowUsage}
          label={label(s)}
        />
      ))}
    </div>
  );
}

/** One bar per session that has a value for the metric; nothing when none do. */
export function MetricSessionBars({
  summary,
  metric,
  orientation,
}: {
  summary: RangeSummaryDto;
  metric: RangeMetricKey;
  orientation: 'vertical' | 'horizontal';
}) {
  const m = RANGE_METRICS.find((x) => x.key === metric)!;
  const bars = summary.sessions.flatMap((s) => {
    const value = s[metric];
    return value === null ? [] : [{ label: label(s), value }];
  });
  if (bars.length === 0) return null;
  const values = bars.map((b) => b.value);
  const min = Math.round(Math.min(...values));
  const max = Math.round(Math.max(...values));
  return (
    <UiBarChart
      bars={bars}
      orientation={orientation}
      yTitle={m.title.toLowerCase()}
      domainMax={metric === 'bloodOxygenPct' ? 100 : undefined}
      summary={`${m.title} per session, ${bars.length} sessions: min ${min}${m.unit}, max ${max}${m.unit}`}
    />
  );
}
