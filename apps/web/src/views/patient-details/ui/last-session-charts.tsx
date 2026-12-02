import type { LastSessionStatsDto } from '@/shared/api';
import { MetricCard } from './metric-card';
import { UiClockRing } from '@/shared/ui/ui-clock-ring';
import { UiEventTimeline } from '@/shared/ui/ui-event-timeline';
import { UiLineChart } from '@/shared/ui/ui-line-chart';
import { SessionHoursCard } from './session-hours-card';
import { UiIconHeart } from '@/shared/ui/icons/ui-icon-heart';
import { UiIconMovement } from '@/shared/ui/icons/ui-icon-movement';
import { UiIconO2 } from '@/shared/ui/icons/ui-icon-o2';
import { UiIconSnoring } from '@/shared/ui/icons/ui-icon-snoring';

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
    <div className="grid grid-cols-3 items-start gap-4">
      <SessionHoursCard
        summary={`Session length ${session.usageHours.toFixed(1)} hours`}
        header={hoursHeader}
      >
        <UiClockRing
          start={start}
          end={end}
          summary={`Session length ${session.usageHours.toFixed(1)} hours`}
          className="size-61.25 self-center"
        />
      </SessionHoursCard>
      <div className="col-span-2 grid grid-cols-2 gap-4">
        <MetricCard
          title="Blood Oxygen"
          icon={<UiIconO2 />}
          info="Average blood oxygen saturation during the session"
          value={fmt(session.bloodOxygenPct, '%')}
          caption="on average"
          status={session.bloodOxygenStatus}
        >
          {spo2.length > 1 && (
            <UiLineChart
              points={toPoints(spo2)}
              start={start}
              end={end}
              yTitle="blood oxygen"
              summary={`Blood oxygen: ${range(
                spo2.map((p) => p.value),
                '%',
              )}`}
            />
          )}
        </MetricCard>
        <MetricCard
          title="Heart Rate"
          icon={<UiIconHeart />}
          info="Average heart rate during the session"
          value={fmt(session.heartRateBpm, '')}
          caption="BPM on average"
          status={session.heartRateStatus}
        >
          {hr.length > 1 && (
            <UiLineChart
              points={toPoints(hr)}
              start={start}
              end={end}
              yTitle="heart rate"
              summary={`Heart rate: ${range(
                hr.map((p) => p.value),
                ' bpm',
              )}`}
            />
          )}
        </MetricCard>
        <MetricCard
          title="Snoring"
          icon={<UiIconSnoring />}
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
          icon={<UiIconMovement />}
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
