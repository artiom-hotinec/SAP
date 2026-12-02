import { chartDomain, formatDuration } from './chart-scale';
import { PLOT, UiChartFrame } from './ui-chart-frame';

export interface UiLineChartPoint {
  /** Timestamp in ms. */
  at: number;
  value: number;
}

export interface UiLineChartProps {
  points: UiLineChartPoint[];
  /** Session start / end in ms (x axis from 0 to the session length). */
  start: number;
  end: number;
  /** Rotated title on the right, e.g. "blood oxygen". */
  yTitle: string;
  /** Screen reader summary, e.g. "Blood oxygen: min 90%, max 98%". */
  summary: string;
  className?: string;
}

/** Inline SVG line curve over the session with grid, y ticks and x axis. Nothing for fewer than 2 points. */
export function UiLineChart({
  points,
  start,
  end,
  yTitle,
  summary,
  className,
}: UiLineChartProps) {
  if (points.length < 2) return null;

  const values = points.map((p) => p.value);
  const domain = chartDomain(Math.min(...values), Math.max(...values));
  const span = Math.max(end - start, 1);
  const x = (at: number) =>
    PLOT.x + 1 + Math.min(Math.max((at - start) / span, 0), 1) * (PLOT.w - 2);
  const y = (v: number) =>
    PLOT.y + (1 - (v - domain.lo) / (domain.hi - domain.lo)) * PLOT.h;
  const d = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${x(p.at).toFixed(1)} ${y(p.value).toFixed(1)}`,
    )
    .join(' ');

  return (
    <UiChartFrame
      summary={summary}
      yTicks={domain.ticks.map(String)}
      yTitle={yTitle}
      xStart="0"
      xEnd={formatDuration(end - start)}
      xTitle="session length (hours)"
      className={className}
    >
      <path
        d={d}
        fill="none"
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="stroke-blue-200"
      />
    </UiChartFrame>
  );
}
