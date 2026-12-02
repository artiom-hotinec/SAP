import type { ReactNode } from 'react';

/** Plot rectangle inside the 295 x 179 chart box (matches the Figma metric cards). */
export const PLOT = { x: 10, y: 10, w: 247, h: 134 } as const;
export const CHART_W = 295;
export const CHART_H = 179;

export interface UiChartFrameProps {
  /** Labels at the top three grid lines, top to bottom (e.g. ["100", "95", "90"]). */
  yTicks?: string[];
  /** Rotated title on the right edge, e.g. "blood oxygen". */
  yTitle?: string;
  /** Labels under the left and right end of the x axis (e.g. "0", "7:30"). */
  xStart?: string;
  xEnd?: string;
  xTitle?: string;
  /** Tick marks on the x axis. */
  xTicks?: number;
  /** Screen reader summary of the whole chart. */
  summary: string;
  /** Drawn in the plot; `PLOT` gives its position. */
  children: ReactNode;
  className?: string;
}

const AXIS_TEXT = 'fill-grey-700 text-[12px]';

/** Inline SVG axes, grid, tick labels and titles shared by the line and bar charts. */
export function UiChartFrame({
  yTicks = [],
  yTitle,
  xStart,
  xEnd,
  xTitle,
  xTicks = 8,
  summary,
  children,
  className,
}: UiChartFrameProps) {
  const rows = [0, 1, 2, 3].map((i) => PLOT.y + (PLOT.h / 3) * i);
  const base = PLOT.y + PLOT.h;
  return (
    <svg
      role="img"
      aria-label={summary}
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      className={className ?? 'w-full'}
    >
      {rows.slice(0, 3).map((y) => (
        <line
          key={y}
          x1={PLOT.x}
          x2={PLOT.x + PLOT.w}
          y1={y}
          y2={y}
          className="stroke-grey-200"
        />
      ))}
      {children}
      <line
        x1={PLOT.x}
        x2={PLOT.x + PLOT.w}
        y1={base}
        y2={base}
        strokeWidth={2}
        className="stroke-grey-500"
      />
      {Array.from({ length: xTicks }, (_, i) => {
        const x = PLOT.x + 6 + ((PLOT.w - 13) / (xTicks - 1)) * i;
        return (
          <line
            key={i}
            x1={x}
            x2={x}
            y1={base}
            y2={base + 8}
            className="stroke-grey-500"
          />
        );
      })}
      {yTicks.map((label, i) => (
        <text
          key={label + i}
          x={PLOT.x + PLOT.w + 3}
          y={rows[i] + 4}
          className={AXIS_TEXT}
        >
          {label}
        </text>
      ))}
      {yTitle && (
        <text
          transform={`translate(${CHART_W - 3} ${PLOT.y + 70}) rotate(-90)`}
          textAnchor="middle"
          className="fill-grey-700 text-[14px]"
        >
          {yTitle}
        </text>
      )}
      {xStart && (
        <text
          x={PLOT.x}
          y={base + 22}
          textAnchor={xStart.length > 2 ? 'start' : 'middle'}
          className={AXIS_TEXT}
        >
          {xStart}
        </text>
      )}
      {xEnd && (
        <text
          x={PLOT.x + PLOT.w}
          y={base + 22}
          textAnchor={xEnd.length > 5 ? 'end' : 'middle'}
          className={AXIS_TEXT}
        >
          {xEnd}
        </text>
      )}
      {xTitle && (
        <text
          x={PLOT.x + PLOT.w / 2}
          y={CHART_H - 3}
          textAnchor="middle"
          className="fill-grey-700 text-[14px]"
        >
          {xTitle}
        </text>
      )}
    </svg>
  );
}
