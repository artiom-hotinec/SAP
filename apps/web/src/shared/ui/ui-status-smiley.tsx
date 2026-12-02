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

/** Badge: a face (smile for Normal, frown for Concerning) with its label below. */
export function UiStatusSmiley({ status, className }: UiStatusSmileyProps) {
  const normal = status === 'NORMAL';
  return (
    <span
      className={clsx(
        'inline-flex flex-col items-center text-body-sm font-bold',
        normal ? 'text-chart-green' : 'text-chart-yellow',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-10">
        <circle
          cx={12}
          cy={12}
          r={10}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.4}
        />
        <circle cx={8.5} cy={9.5} r={1.2} fill="currentColor" />
        <circle cx={15.5} cy={9.5} r={1.2} fill="currentColor" />
        <path
          d={normal ? 'M7.5 14q4.5 4 9 0' : 'M8 15.5h8'}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.4}
          strokeLinecap="round"
        />
      </svg>
      {LABEL[status]}
    </span>
  );
}
