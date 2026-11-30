import clsx from 'clsx';

export type UiStatus = 'NORMAL' | 'CONCERNING';

export interface UiStatusSmileyProps {
  status: UiStatus;
  className?: string;
}

const LABEL: Record<UiStatus, string> = {
  NORMAL: 'Normal',
  CONCERNING: 'Concerning',
};

/** Smiley (Normal) or frowny (Concerning) face with a visible label. */
export function UiStatusSmiley({ status, className }: UiStatusSmileyProps) {
  const normal = status === 'NORMAL';
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 text-body-sm font-bold',
        normal ? 'text-green-500' : 'text-red-500',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
        <circle
          cx={12}
          cy={12}
          r={10}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        />
        <circle cx={8.5} cy={9.5} r={1.2} fill="currentColor" />
        <circle cx={15.5} cy={9.5} r={1.2} fill="currentColor" />
        <path
          d={normal ? 'M8 14.5q4 4 8 0' : 'M8 16.5q4-4 8 0'}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </svg>
      {LABEL[status]}
    </span>
  );
}
