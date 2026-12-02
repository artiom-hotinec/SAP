import clsx from 'clsx';

export interface UiClockRingProps {
  /** Session start / end in ms. The arc covers the span on a 12-hour dial. */
  start: number;
  end: number;
  /** Screen reader summary, e.g. "Slept 10:30 PM to 6:45 AM, 8.2 hours". */
  summary: string;
  className?: string;
}

const R = 43.5;
const C = 2 * Math.PI * R;
const HALF_DAY_MS = 12 * 3600 * 1000;

/** Inline SVG clock face with a ring; the blue arc shows when the session ran on a 12-hour dial. */
export function UiClockRing({
  start,
  end,
  summary,
  className,
}: UiClockRingProps) {
  const s = new Date(start);
  const startFraction =
    ((s.getHours() % 12) * 3600 + s.getMinutes() * 60 + s.getSeconds()) /
    (12 * 3600);
  const lengthFraction = Math.min(Math.max((end - start) / HALF_DAY_MS, 0), 1);

  return (
    <svg
      role="img"
      aria-label={summary}
      viewBox="0 0 100 100"
      className={clsx('size-24 text-blue-300', className)}
    >
      <circle
        cx={50}
        cy={50}
        r={R}
        fill="none"
        strokeWidth={13}
        className="stroke-grey-200"
      />
      <circle
        cx={50}
        cy={50}
        r={R}
        fill="none"
        stroke="currentColor"
        strokeWidth={13}
        strokeDasharray={`${lengthFraction * C} ${C}`}
        transform={`rotate(${startFraction * 360 - 90} 50 50)`}
      />
      <circle cx={50} cy={50} r={36.5} className="fill-white" />
      {Array.from({ length: 12 }, (_, i) => {
        const n = i === 0 ? 12 : i;
        const a = (i / 12) * 2 * Math.PI;
        const major = n % 3 === 0;
        return (
          <text
            key={n}
            x={50 + Math.sin(a) * 28}
            y={50 - Math.cos(a) * 28 + 1.6}
            textAnchor="middle"
            fontSize={major ? 5 : 4.2}
            fontWeight={major ? 700 : 400}
            className="fill-grey-900"
          >
            {n}
          </text>
        );
      })}
    </svg>
  );
}
