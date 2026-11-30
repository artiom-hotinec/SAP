import type { ComparisonDto, MetricPairDto } from '@/shared/api';
import { MetricCard } from './metric-card';

interface CompareMetric {
  key: 'bloodOxygen' | 'heartRate' | 'snoringHours';
  title: string;
  info: string;
  unit: string;
  digits: number;
}

const METRICS: CompareMetric[] = [
  {
    key: 'bloodOxygen',
    title: 'Blood Oxygen',
    info: '7-session KAM average next to the blood oxygen saturation from the sleep study',
    unit: '%',
    digits: 0,
  },
  {
    key: 'heartRate',
    title: 'Heart Rate',
    info: '7-session KAM average next to the heart rate from the sleep study',
    unit: ' bpm',
    digits: 0,
  },
  {
    key: 'snoringHours',
    title: 'Snoring',
    info: 'Snoring in hours: the KAM average per session (converted from minutes) next to the sleep study',
    unit: ' h',
    digits: 1,
  },
];

const NO_SLEEP_STUDY_TEXT =
  'No sleep study data for this patient. Showing KAM averages only.';

/** Compare tab: per metric, the 7-session KAM average (grey) next to the sleep-study value (orange). */
export function CompareStats({ comparison }: { comparison: ComparisonDto }) {
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="Legend" className="flex gap-6 text-body-sm text-grey-700">
        <LegendItem color="bg-grey-500" label="KAM device" />
        <LegendItem color="bg-chart-orange" label="Sleep Study" />
      </ul>
      {!comparison.hasSleepStudy && (
        <p role="status" className="text-body-md text-grey-700">
          {NO_SLEEP_STUDY_TEXT}
        </p>
      )}
      <div className="grid grid-cols-3 gap-4">
        {METRICS.map((m) => (
          <MetricCard
            key={m.key}
            title={m.title}
            info={m.info}
            value=""
            status={null}
            hideValue
          >
            <PairBars pair={comparison[m.key]} metric={m} />
          </MetricCard>
        ))}
      </div>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className={`size-3 rounded-sm ${color}`} />
      {label}
    </li>
  );
}

function format(value: number | null, m: CompareMetric) {
  return value === null ? '--' : `${value.toFixed(m.digits)}${m.unit}`;
}

function PairBars({
  pair,
  metric,
}: {
  pair: MetricPairDto;
  metric: CompareMetric;
}) {
  const max = Math.max(pair.kam ?? 0, pair.sleepStudy ?? 0);
  const rows = [
    { label: 'KAM device', value: pair.kam, color: 'bg-grey-500' },
    { label: 'Sleep Study', value: pair.sleepStudy, color: 'bg-chart-orange' },
  ];
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r) => {
        const width = r.value !== null && max > 0 ? (r.value / max) * 100 : 0;
        return (
          <div key={r.label} className="flex flex-col gap-1">
            <p className="flex justify-between text-body-sm text-grey-600">
              <span>{r.label}</span>
              <span className="font-bold text-grey-800">
                {format(r.value, metric)}
              </span>
            </p>
            <div className="h-3 rounded-sm bg-grey-200">
              <div
                role="img"
                aria-label={`${metric.title}, ${r.label}: ${format(r.value, metric)}`}
                className={`h-full rounded-sm ${r.color}`}
                style={{ width: `${width}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
