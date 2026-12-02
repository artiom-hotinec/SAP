import { formatDuration } from './chart-scale';
import { PLOT } from './ui-chart-frame';

export interface UiTimelineEvent {
  /** Timestamp in ms. */
  at: number;
  durationSeconds: number;
}

export interface UiEventTimelineProps {
  events: UiTimelineEvent[];
  /** Session start / end in ms. */
  start: number;
  end: number;
  /** Screen reader summary, e.g. "Snoring: 4 events, 12 minutes in total". */
  summary: string;
  className?: string;
}

const W = 295;
const H = 96;
const AXIS_Y = 50;
const TEXT = 'fill-grey-700 text-[12px]';

/** Inline SVG strip: one thin bar per event along the session, with an x axis from 0 to the session length. */
export function UiEventTimeline({
  events,
  start,
  end,
  summary,
  className,
}: UiEventTimelineProps) {
  const span = Math.max(end - start, 1);
  return (
    <svg
      role="img"
      aria-label={summary}
      viewBox={`0 0 ${W} ${H}`}
      className={className ?? 'w-full'}
    >
      {events.map((e, i) => {
        const x = Math.min(
          Math.max(PLOT.x + ((e.at - start) / span) * PLOT.w, PLOT.x),
          PLOT.x + PLOT.w - 2,
        );
        const w = Math.max(((e.durationSeconds * 1000) / span) * PLOT.w, 2);
        return (
          <rect
            key={i}
            x={x}
            y={AXIS_Y - 42}
            width={Math.min(w, PLOT.x + PLOT.w - x)}
            height={40}
            rx={1}
            className="fill-blue-300"
          />
        );
      })}
      <line
        x1={PLOT.x}
        x2={PLOT.x + PLOT.w}
        y1={AXIS_Y}
        y2={AXIS_Y}
        strokeWidth={2}
        className="stroke-grey-500"
      />
      {Array.from({ length: 8 }, (_, i) => {
        const x = PLOT.x + 6 + ((PLOT.w - 13) / 7) * i;
        return (
          <line
            key={i}
            x1={x}
            x2={x}
            y1={AXIS_Y}
            y2={AXIS_Y + 8}
            className="stroke-grey-500"
          />
        );
      })}
      <text x={PLOT.x} y={AXIS_Y + 22} textAnchor="middle" className={TEXT}>
        0
      </text>
      <text
        x={PLOT.x + PLOT.w}
        y={AXIS_Y + 22}
        textAnchor="middle"
        className={TEXT}
      >
        {formatDuration(end - start)}
      </text>
      <text
        x={PLOT.x + PLOT.w / 2}
        y={H - 3}
        textAnchor="middle"
        className="fill-grey-700 text-[14px]"
      >
        session length (hours)
      </text>
    </svg>
  );
}
