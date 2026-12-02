const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 5000];

export interface ChartDomain {
  /** Value at the top grid line. */
  hi: number;
  /** Value at the baseline (3 steps below `hi`). */
  lo: number;
  step: number;
  /** Labels for the top three grid lines, top to bottom. */
  ticks: number[];
}

/**
 * A 3-step axis (top three grid lines labelled, baseline one step below the last label)
 * that contains [min, max]. `fromZero` pins the baseline at 0 (counts).
 */
export function chartDomain(
  min: number,
  max: number,
  fromZero = false,
): ChartDomain {
  const lowest = fromZero ? 0 : min;
  for (const step of STEPS) {
    const hi = Math.ceil(max / step) * step;
    const lo = fromZero ? 0 : hi - 3 * step;
    if (fromZero ? hi <= 3 * step : lo <= lowest) {
      const top = fromZero ? 3 * step : hi;
      return {
        hi: top,
        lo: fromZero ? 0 : lo,
        step,
        ticks: [top, top - step, top - 2 * step],
      };
    }
  }
  const step = Math.ceil((max - lowest) / 3) || 1;
  return {
    hi: max,
    lo: max - 3 * step,
    step,
    ticks: [max, max - step, max - 2 * step],
  };
}

/** "7:30" for a duration in ms. */
export function formatDuration(ms: number) {
  const minutes = Math.max(Math.round(ms / 60000), 0);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
