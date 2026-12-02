import clsx from 'clsx';

export interface UiBarChartBar {
  /** Short axis label, e.g. "Nov 3". */
  label: string;
  value: number;
}

export interface UiBarChartProps {
  bars: UiBarChartBar[];
  /** `vertical` (columns, 7 sessions) or `horizontal` (rows, 30 sessions). */
  orientation?: 'vertical' | 'horizontal';
  /** Screen reader summary, e.g. "Heart rate per session: min 58 bpm, max 71 bpm". */
  summary: string;
  className?: string;
}

const LONG = 100;
const THICKNESS = 100;

/**
 * Inline SVG bar chart, one bar per entry, scaled from 0 to the largest value.
 * Renders nothing for an empty list; all-zero values draw flat (no NaN).
 */
export function UiBarChart({
  bars,
  orientation = 'vertical',
  summary,
  className,
}: UiBarChartProps) {
  if (bars.length === 0) return null;

  const max = Math.max(...bars.map((b) => b.value), 0);
  const scale = max > 0 ? 1 / max : 0;
  const slot = THICKNESS / bars.length;
  const barSize = slot * 0.7;
  const vertical = orientation === 'vertical';

  return (
    <svg
      role="img"
      aria-label={summary}
      viewBox={
        vertical ? `0 0 ${THICKNESS} ${LONG}` : `0 0 ${LONG} ${THICKNESS}`
      }
      preserveAspectRatio="none"
      className={clsx('w-full text-blue-200', vertical && 'h-32', className)}
      style={vertical ? undefined : { height: `${bars.length * 0.75}rem` }}
    >
      {bars.map((b, i) => {
        const length = Math.max(b.value, 0) * scale * LONG;
        const offset = i * slot + (slot - barSize) / 2;
        return (
          <rect
            key={`${b.label}-${i}`}
            fill="currentColor"
            rx={1}
            {...(vertical
              ? {
                  x: offset,
                  y: LONG - length,
                  width: barSize,
                  height: length,
                }
              : { x: 0, y: offset, width: length, height: barSize })}
          >
            <title>{`${b.label}: ${b.value}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}
