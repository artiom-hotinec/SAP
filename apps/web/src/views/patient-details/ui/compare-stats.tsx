import type { ComparisonDto, MetricPairDto } from '@/shared/api';
import { UiIconHeart } from '@/shared/ui/icons/ui-icon-heart';
import { UiIconO2 } from '@/shared/ui/icons/ui-icon-o2';
import { UiIconSnoring } from '@/shared/ui/icons/ui-icon-snoring';
import { MetricCard } from './metric-card';

interface CompareMetric {
  key: 'bloodOxygen' | 'heartRate' | 'snoringHours';
  title: string;
  icon: React.ReactNode;
  info: string;
  unit: string;
  digits: number;
  /** Text after the KAM value and after the sleep-study value. */
  kamCaption: string;
  studyCaption: string;
}

const METRICS: CompareMetric[] = [
  {
    key: 'bloodOxygen',
    title: 'Blood Oxygen',
    icon: <UiIconO2 />,
    info: '7-session KAM average next to the blood oxygen saturation from the sleep study',
    unit: '%',
    digits: 0,
    kamCaption: 'on average over 7 sessions',
    studyCaption: 'Sleep Study level',
  },
  {
    key: 'heartRate',
    title: 'Heart Rate',
    icon: <UiIconHeart />,
    info: '7-session KAM average next to the heart rate from the sleep study',
    unit: '',
    digits: 0,
    kamCaption: 'BPM on average over 7 sessions',
    studyCaption: 'Sleep Study BPM',
  },
  {
    key: 'snoringHours',
    title: 'Snoring',
    icon: <UiIconSnoring />,
    info: 'Snoring in hours: the KAM average per session (converted from minutes) next to the sleep study',
    unit: '',
    digits: 1,
    kamCaption: 'hours on average over 7 sessions',
    studyCaption: 'Sleep Study hours',
  },
];

const NO_SLEEP_STUDY_TEXT =
  'No sleep study data for this patient. Showing KAM averages only.';

/** Compare tab: per metric, the 7-session KAM average (grey) above the sleep-study value (orange), legend below. */
export function CompareStats({ comparison }: { comparison: ComparisonDto }) {
  return (
    <div className="flex flex-col gap-4">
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
            icon={m.icon}
            info={m.info}
            value=""
            status={null}
            hideValue
          >
            <PairValues pair={comparison[m.key]} metric={m} />
          </MetricCard>
        ))}
      </div>
      <ul
        aria-label="Legend"
        className="flex justify-end gap-6 text-body-sm text-grey-700"
      >
        <LegendItem color="bg-grey-700" label="KAM device" />
        <LegendItem color="bg-chart-orange" label="Sleep Study" />
      </ul>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden="true" className={`size-3 rounded-full ${color}`} />
      {label}
    </li>
  );
}

function format(value: number | null, m: CompareMetric) {
  if (value === null) return '--';
  const text = value.toFixed(m.digits);
  return m.key === 'bloodOxygen' ? `${text}%` : text;
}

function PairValues({
  pair,
  metric,
}: {
  pair: MetricPairDto;
  metric: CompareMetric;
}) {
  const rows = [
    {
      value: pair.kam,
      caption: metric.kamCaption,
      color: 'text-grey-700',
    },
    {
      value: pair.sleepStudy,
      caption: metric.studyCaption,
      color: 'text-chart-orange',
    },
  ];
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r) => (
        <p key={r.caption} className="flex items-baseline gap-2">
          <span className={`text-h1 ${r.color}`}>
            {format(r.value, metric)}
          </span>
          <span className="text-body-md text-grey-700">{r.caption}</span>
        </p>
      ))}
    </div>
  );
}
