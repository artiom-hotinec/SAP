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

const PANEL_ID = 'kam-stats-panel';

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
      className="flex flex-col gap-4 rounded-lg bg-grey-100 p-6"
    >
      <h2 className="text-body-md font-bold text-grey-800">KAM Stats</h2>
      <UiTabBar
        aria-label="KAM Stats range"
        tabs={TABS}
        value={tab}
        onValueChange={setTab}
        panelId={PANEL_ID}
      />
      <div
        id={PANEL_ID}
        role="tabpanel"
        aria-labelledby={`${PANEL_ID}-tab-${tab}`}
      >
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
      </div>
    </section>
  );
}

function LastSessionSummary({ session }: { session: LastSessionStatsDto }) {
  const hours = Math.floor(session.usageHours);
  const minutes = Math.round((session.usageHours - hours) * 60);
  const details = [
    { label: 'Start', value: timeFormat.format(new Date(session.startedAt)) },
    { label: 'End', value: timeFormat.format(new Date(session.endedAt)) },
  ];

  return (
    <LastSessionCharts
      session={session}
      hoursHeader={
        <>
          <p className="text-h3 text-grey-800">
            {hours}:{String(minutes).padStart(2, '0')}
          </p>
          <p className="text-center text-body-md font-bold text-grey-800">
            {formatDate(session.startedAt)}
          </p>
          <dl className="flex flex-col gap-4">
            {details.map((d) => (
              <div key={d.label} className="text-center">
                <dt className="text-body-md text-grey-700">{d.label}</dt>
                <dd className="text-h2 text-grey-800">{d.value}</dd>
              </div>
            ))}
          </dl>
        </>
      }
    />
  );
}

/** A patient with no sessions has no KAM averages: show the same empty state as the other tabs. */
function hasKamAverages(c: ComparisonDto) {
  return [c.bloodOxygen, c.heartRate, c.snoringHours].some(
    (m) => m.kam !== null,
  );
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
