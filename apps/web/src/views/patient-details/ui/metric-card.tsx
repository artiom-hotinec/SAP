import type { MetricStatus } from '@/shared/api';
import { UiStatusSmiley } from '@/shared/ui/ui-status-smiley';

interface MetricCardProps {
  title: string;
  info: string;
  value: string;
  /** Small text after the headline value, e.g. "on average". */
  caption?: string;
  status: MetricStatus | null;
  children?: React.ReactNode;
  /** Skip the headline value (the chart carries the values). */
  hideValue?: boolean;
}

/** Card for one metric: title with info icon, status smiley, headline value and an optional chart. */
export function MetricCard({
  title,
  info,
  value,
  caption,
  status,
  children,
  hideValue,
}: MetricCardProps) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg bg-white p-4"
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 text-body-md font-bold text-blue-300">
          {title}
          <span
            role="img"
            aria-label={info}
            title={info}
            className="inline-flex size-4 items-center justify-center rounded-full border border-grey-600 text-[10px] text-grey-600"
          >
            i
          </span>
        </h3>
        {status && <UiStatusSmiley status={status} />}
      </header>
      {!hideValue && (
        <p className="flex items-baseline gap-2">
          <span className="text-h3 text-grey-800">{value}</span>
          {caption && (
            <span className="text-body-sm text-grey-600">{caption}</span>
          )}
        </p>
      )}
      {children}
    </section>
  );
}
