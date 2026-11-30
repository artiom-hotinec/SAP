import clsx from 'clsx';

export interface UiLineChartPoint {
  /** Timestamp in ms. */
  at: number;
  value: number;
}

export interface UiLineChartProps {
  points: UiLineChartPoint[];
  /** Screen reader summary, e.g. "Blood oxygen: min 90%, max 98%, average 95%". */
  summary: string;
  unit?: string;
  className?: string;
}

const W = 400;
const H = 100;
const PAD = 6;

/** Inline SVG line curve over time. Renders nothing for fewer than 2 points. */
export function UiLineChart({
  points,
  summary,
  unit = '',
  className,
}: UiLineChartProps) {
  if (points.length < 2) return null;

  const t0 = points[0].at;
  const t1 = points[points.length - 1].at;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (at: number) =>
    PAD + (t1 === t0 ? 0 : ((at - t0) / (t1 - t0)) * (W - 2 * PAD));
  const y = (v: number) =>
    max === min ? H / 2 : H - PAD - ((v - min) / (max - min)) * (H - 2 * PAD);
  const d = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${x(p.at).toFixed(1)} ${y(p.value).toFixed(1)}`,
    )
    .join(' ');

  return (
    <figure className={clsx('m-0', className)}>
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-24 w-full text-blue-200"
      >
        <path
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <figcaption className="flex justify-between text-body-sm text-grey-600">
        <span>
          min {Math.round(min)}
          {unit}
        </span>
        <span>
          max {Math.round(max)}
          {unit}
        </span>
      </figcaption>
    </figure>
  );
}
