import type { LastSessionStatsDto, MetricStatus } from '@/shared/api';
import { UiClockRing } from '@/shared/ui/ui-clock-ring';
import { UiEventTimeline } from '@/shared/ui/ui-event-timeline';
import { UiLineChart } from '@/shared/ui/ui-line-chart';
import { UiStatusSmiley } from '@/shared/ui/ui-status-smiley';

const time = (iso: string) => new Date(iso).getTime();

const fmt = (v: number | null, unit: string) =>
  v === null ? '--' : `${Math.round(v)}${unit}`;

interface MetricCardProps {
  title: string;
  info: string;
  value: string;
  status: MetricStatus | null;
  children?: React.ReactNode;
}

function MetricCard({ title, info, value, status, children }: MetricCardProps) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-grey-500 p-4"
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 text-body-md font-bold text-grey-800">
          {title}
          <span
            role="img"
            aria-label={info}
            title={info}
            className="inline-flex size-4 items-center justify-center rounded-full border border-grey-600 text-[10px] text-grey-600"
          >
            i
          </span>
        </h3>
        {status && <UiStatusSmiley status={status} />}
      </header>
      <p className="text-body-lg font-bold text-grey-800">{value}</p>
      {children}
    </section>
  );
}

function range(values: number[], unit: string) {
  return `min ${Math.round(Math.min(...values))}${unit}, max ${Math.round(Math.max(...values))}${unit}`;
}

/** Last session tab: clock ring plus a card per metric. A chart is omitted when its session has no samples. */
export function LastSessionCharts({
  session,
}: {
  session: LastSessionStatsDto;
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
    <div className="grid grid-cols-[auto_1fr] items-start gap-6">
      <UiClockRing
        start={start}
        end={end}
        summary={`Session length ${session.usageHours.toFixed(1)} hours`}
        className="w-40"
      />
      <div className="grid grid-cols-2 gap-4">
        <MetricCard
          title="Blood Oxygen"
          info="Average blood oxygen saturation during the session"
          value={fmt(session.bloodOxygenPct, '%')}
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
          value={fmt(session.heartRateBpm, ' bpm')}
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
          value={fmt(session.snoringMinutes, ' min')}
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
