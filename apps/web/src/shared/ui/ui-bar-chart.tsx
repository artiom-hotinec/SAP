import { chartDomain } from './chart-scale';
import { PLOT, UiChartFrame } from './ui-chart-frame';

export interface UiBarChartBar {
  /** Short axis label, e.g. "Nov 3". */
  label: string;
  value: number;
}

export interface UiBarChartProps {
  bars: UiBarChartBar[];
  /** `vertical` (columns, 7 sessions) or `horizontal` (rows, 30 sessions). */
  orientation?: 'vertical' | 'horizontal';
  /** Rotated title on the right edge, e.g. "heart rate". */
  yTitle?: string;
  /** Fixed top of the axis (e.g. 100 for a percentage); otherwise it follows the data. */
  domainMax?: number;
  /** Screen reader summary, e.g. "Heart rate per session: min 58 bpm, max 71 bpm". */
  summary: string;
  className?: string;
}

/**
 * Inline SVG bar chart with axes, one bar per entry, scaled from 0.
 * Renders nothing for an empty list; all-zero values draw flat (no NaN).
 */
export function UiBarChart({
  bars,
  orientation = 'vertical',
  yTitle,
  domainMax,
  summary,
  className,
}: UiBarChartProps) {
  if (bars.length === 0) return null;

  const max = Math.max(...bars.map((b) => b.value), 0);
  const domain =
    domainMax === undefined
      ? chartDomain(0, max, true)
      : {
          hi: domainMax,
          ticks: [domainMax, (domainMax * 2) / 3, domainMax / 3].map(
            Math.round,
          ),
        };
  const vertical = orientation === 'vertical';
  const slot = (vertical ? PLOT.w : PLOT.h) / bars.length;
  const size = slot * 0.7;
  const share = (v: number) => Math.min(Math.max(v / domain.hi, 0), 1);

  return (
    <UiChartFrame
      summary={summary}
      yTicks={vertical ? domain.ticks.map(String) : undefined}
      yTitle={yTitle}
      xStart={vertical ? bars[0].label : '0'}
      xEnd={vertical ? bars[bars.length - 1].label : String(domain.hi)}
      xTitle={vertical ? 'session' : undefined}
      xTicks={vertical ? Math.max(bars.length, 2) : 8}
      className={className}
    >
      {bars.map((b, i) => {
        const length = share(b.value) * (vertical ? PLOT.h : PLOT.w);
        const offset = i * slot + (slot - size) / 2;
        return (
          <rect
            key={`${b.label}-${i}`}
            rx={1}
            className="fill-blue-200"
            {...(vertical
              ? {
                  x: PLOT.x + offset,
                  y: PLOT.y + PLOT.h - length,
                  width: size,
                  height: length,
                }
              : {
                  x: PLOT.x,
                  y: PLOT.y + offset,
                  width: length,
                  height: size,
                })}
          >
            <title>{`${b.label}: ${b.value}`}</title>
          </rect>
        );
      })}
    </UiChartFrame>
  );
}
