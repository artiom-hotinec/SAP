import clsx from 'clsx';

export interface UiClockRingProps {
  /** Session start / end in ms. The arc covers the span on a 12-hour dial. */
  start: number;
  end: number;
  /** Screen reader summary, e.g. "Slept 10:30 PM to 6:45 AM, 8.2 hours". */
  summary: string;
  className?: string;
}

const R = 40;
const C = 2 * Math.PI * R;
const HALF_DAY_MS = 12 * 3600 * 1000;

/** Inline SVG ring; the arc shows when the session ran on a 12-hour dial. */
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
      className={clsx('size-24 text-blue-200', className)}
    >
      <circle
        cx={50}
        cy={50}
        r={R}
        fill="none"
        strokeWidth={10}
        className="stroke-grey-200"
      />
      <circle
        cx={50}
        cy={50}
        r={R}
        fill="none"
        stroke="currentColor"
        strokeWidth={10}
        strokeDasharray={`${lengthFraction * C} ${C}`}
        transform={`rotate(${startFraction * 360 - 90} 50 50)`}
      />
    </svg>
  );
}
