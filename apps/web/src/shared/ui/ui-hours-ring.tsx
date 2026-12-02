import clsx from 'clsx';

export interface UiHoursRingProps {
  hours: number;
  /** Hours that fill the ring completely. */
  target?: number;
  /** Usage below the minimum: the ring turns red. */
  low?: boolean;
  /** Caption under the ring, e.g. "Nov 3". */
  label?: string;
  className?: string;
}

const R = 40;
const C = 2 * Math.PI * R;

/** Small ring with the session's hours in the middle; red when `low`. */
export function UiHoursRing({
  hours,
  target = 8,
  low = false,
  label,
  className,
}: UiHoursRingProps) {
  const fraction = Math.min(Math.max(hours / target, 0), 1);
  const text = `${hours.toFixed(1)} h`;

  return (
    <figure className={clsx('flex flex-col items-center gap-1', className)}>
      <svg
        role="img"
        aria-label={`${label ? `${label}: ` : ''}${text}${low ? ', below the minimum' : ''}`}
        viewBox="0 0 100 100"
        className={clsx('size-14', low ? 'text-red-500' : 'text-blue-200')}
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
          strokeLinecap="round"
          strokeDasharray={`${fraction * C} ${C}`}
          transform="rotate(-90 50 50)"
        />
        <text
          x={50}
          y={57}
          textAnchor="middle"
          fontSize={22}
          fontWeight={700}
          className="fill-grey-800"
        >
          {hours.toFixed(1)}
        </text>
      </svg>
      {label && (
        <figcaption className="text-body-sm text-grey-600" aria-hidden="true">
          {label}
        </figcaption>
      )}
    </figure>
  );
}
