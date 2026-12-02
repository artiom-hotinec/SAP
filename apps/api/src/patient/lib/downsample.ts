/** Upper bound of points returned per metric series in the stats response. */
export const MAX_SERIES_POINTS = 120;

/**
 * Picks at most `max` evenly spaced points from a time-ordered list, always
 * keeping the first and the last one. Returns the input when it already fits.
 */
export function downsample<T>(points: T[], max: number): T[] {
  if (max < 1) return [];
  if (points.length <= max) return points;
  if (max === 1) return [points[0]];
  const last = points.length - 1;
  return Array.from(
    { length: max },
    (_, i) => points[Math.round((i * last) / (max - 1))],
  );
}
