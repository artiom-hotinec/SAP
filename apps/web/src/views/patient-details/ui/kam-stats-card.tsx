'use client';

import { useState } from 'react';
import { usePatientStatsQuery } from '@/entities/patient-stats';
import type { ComparisonDto, LastSessionStatsDto } from '@/shared/api';
import { formatDate } from '@/shared/lib';
import { CompareStats } from './compare-stats';
import { LastSessionCharts } from './last-session-charts';
import { RangeStats } from './range-stats';
import { UiTabBar, type UiTabBarItem } from '@/shared/ui/ui-tab-bar';

type KamTab = 'last' | '7' | '30' | 'compare';

const TABS: UiTabBarItem<KamTab>[] = [
  { value: 'last', label: 'Last session' },
  { value: '7', label: '7 sessions' },
  { value: '30', label: '30 sessions' },
  { value: 'compare', label: 'Compare with sleep study' },
];

const EMPTY_TEXT = "Stats unavailable. Patient hasn't connected KAM device";

const timeFormat = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
});

/** "KAM Stats" card on the patient page. Last session, 7 / 30 sessions and Compare with sleep study. */
export function KamStatsCard({ patientId }: { patientId: string }) {
  const [tab, setTab] = useState<KamTab>('last');
  const { data, isPending, isError, refetch } = usePatientStatsQuery(
    patientId,
    tab,
  );

  return (
    <section
      aria-label="KAM Stats"
      className="flex flex-col gap-4 rounded-lg border border-grey-500 bg-white p-6"
    >
      <h2 className="text-body-md font-bold text-grey-800">KAM Stats</h2>
      <UiTabBar
        aria-label="KAM Stats range"
        tabs={TABS}
        value={tab}
        onValueChange={setTab}
      />
      {isPending ? (
        <KamStatsSkeleton />
      ) : isError && !data ? (
        <p role="alert" className="text-body-md text-grey-700">
          Failed to load stats.
          <button
            type="button"
            onClick={() => void refetch()}
            className="ml-2 text-blue-200 underline"
          >
            Retry
          </button>
        </p>
      ) : tab === 'last' ? (
        data.session ? (
          <LastSessionSummary session={data.session} />
        ) : (
          <p className="text-body-md text-grey-700">{EMPTY_TEXT}</p>
        )
      ) : tab === 'compare' ? (
        data.comparison && hasKamAverages(data.comparison) ? (
          <CompareStats comparison={data.comparison} />
        ) : (
          <p className="text-body-md text-grey-700">{EMPTY_TEXT}</p>
        )
      ) : data.summary && data.summary.sessions.length > 0 ? (
        <RangeStats summary={data.summary} />
      ) : (
        <p className="text-body-md text-grey-700">{EMPTY_TEXT}</p>
      )}
    </section>
  );
}

function LastSessionSummary({ session }: { session: LastSessionStatsDto }) {
  const items: { label: string; value: string }[] = [
    { label: 'Hours', value: `${session.usageHours.toFixed(1)} h` },
    { label: 'Date', value: formatDate(session.startedAt) },
    { label: 'Start', value: timeFormat.format(new Date(session.startedAt)) },
    { label: 'End', value: timeFormat.format(new Date(session.endedAt)) },
    { label: 'Blood Oxygen (avg)', value: fmt(session.bloodOxygenPct, '%') },
    { label: 'Heart Rate (avg)', value: fmt(session.heartRateBpm, ' bpm') },
    { label: 'Snoring (total)', value: fmt(session.snoringMinutes, ' min') },
    { label: 'Movement (total)', value: fmt(session.movementCount, '') },
  ];

  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-4 gap-x-6 gap-y-4">
        {items.map((i) => (
          <div key={i.label}>
            <dt className="text-body-sm text-grey-600">{i.label}</dt>
            <dd className="text-body-lg font-bold text-grey-800">{i.value}</dd>
          </div>
        ))}
      </dl>
      <LastSessionCharts session={session} />
    </div>
  );
}

/** A patient with no sessions has no KAM averages: show the same empty state as the other tabs. */
function hasKamAverages(c: ComparisonDto) {
  return [c.bloodOxygen, c.heartRate, c.snoringHours].some(
    (m) => m.kam !== null,
  );
}

function fmt(value: number | null, unit: string) {
  return value === null ? '--' : `${Math.round(value)}${unit}`;
}

function KamStatsSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading stats"
      className="h-28 animate-pulse rounded-lg bg-grey-200"
    />
  );
}
