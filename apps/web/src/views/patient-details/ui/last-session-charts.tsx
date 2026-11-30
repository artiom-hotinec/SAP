import type { LastSessionStatsDto } from '@/shared/api';
import { MetricCard } from './metric-card';
import { UiClockRing } from '@/shared/ui/ui-clock-ring';
import { UiEventTimeline } from '@/shared/ui/ui-event-timeline';
import { UiLineChart } from '@/shared/ui/ui-line-chart';

const time = (iso: string) => new Date(iso).getTime();

const fmt = (v: number | null, unit: string) =>
  v === null ? '--' : `${Math.round(v)}${unit}`;

function range(values: number[], unit: string) {
  return `min ${Math.round(Math.min(...values))}${unit}, max ${Math.round(Math.max(...values))}${unit}`;
}

/** Last session tab: clock ring plus a card per metric. A chart is omitted when its session has no samples. */
export function LastSessionCharts({
  session,
  hoursHeader,
}: {
  session: LastSessionStatsDto;
  /** Hours, date, start and end shown in the Session Hours card above the ring. */
  hoursHeader?: React.ReactNode;
}) {
  const start = time(session.startedAt);
  const end = time(session.endedAt);
  const toPoints = (s: LastSessionStatsDto['bloodOxygenSeries']) =>
    s.map((p) => ({ at: time(p.at), value: p.value }));
  const toEvents = (e: LastSessionStatsDto['snoringEvents']) =>
    e.map((x) => ({ at: time(x.at), durationSeconds: x.durationSeconds }));

  const spo2 = session.bloodOxygenSeries;
  const hr = session.heartRateSeries;
  const snoring = session.snoringEvents;
  const movement = session.movementEvents;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_2fr] items-start gap-4">
      <section
        aria-label="Session Hours"
        className="flex flex-col items-center gap-4 rounded-lg bg-white p-4"
      >
        <h3 className="self-start text-body-md font-bold text-blue-300">
          Session Hours
        </h3>
        {hoursHeader}
        <UiClockRing
          start={start}
          end={end}
          summary={`Session length ${session.usageHours.toFixed(1)} hours`}
          className="w-40"
        />
      </section>
      <div className="grid grid-cols-2 gap-4">
        <MetricCard
          title="Blood Oxygen"
          info="Average blood oxygen saturation during the session"
          value={fmt(session.bloodOxygenPct, '%')}
          caption="on average"
          status={session.bloodOxygenStatus}
        >
          {spo2.length > 1 && (
            <UiLineChart
              points={toPoints(spo2)}
              unit="%"
              summary={`Blood oxygen: ${range(
                spo2.map((p) => p.value),
                '%',
              )}`}
            />
          )}
        </MetricCard>
        <MetricCard
          title="Heart Rate"
          info="Average heart rate during the session"
          value={fmt(session.heartRateBpm, '')}
          caption="BPM on average"
          status={session.heartRateStatus}
        >
          {hr.length > 1 && (
            <UiLineChart
              points={toPoints(hr)}
              unit=" bpm"
              summary={`Heart rate: ${range(
                hr.map((p) => p.value),
                ' bpm',
              )}`}
            />
          )}
        </MetricCard>
        <MetricCard
          title="Snoring"
          info="Total time snoring during the session"
          value={fmt(session.snoringMinutes, '')}
          caption="minutes total"
          status={session.snoringStatus}
        >
          {snoring.length > 0 && (
            <UiEventTimeline
              events={toEvents(snoring)}
              start={start}
              end={end}
              summary={`Snoring: ${snoring.length} events, ${fmt(session.snoringMinutes, ' minutes')} in total`}
            />
          )}
        </MetricCard>
        <MetricCard
          title="Movement"
          info="Number of movements during the session"
          value={fmt(session.movementCount, '')}
          caption="movements"
          status={session.movementStatus}
        >
          {movement.length > 0 && (
            <UiEventTimeline
              events={toEvents(movement)}
              start={start}
              end={end}
              summary={`Movement: ${movement.length} events`}
            />
          )}
        </MetricCard>
      </div>
    </div>
  );
}
