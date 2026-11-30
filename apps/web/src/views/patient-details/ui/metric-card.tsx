import type { MetricStatus } from '@/shared/api';
import { UiStatusSmiley } from '@/shared/ui/ui-status-smiley';

interface MetricCardProps {
  title: string;
  info: string;
  value: string;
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
  status,
  children,
  hideValue,
}: MetricCardProps) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-grey-500 p-4"
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 text-body-md font-bold text-grey-800">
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
        <p className="text-body-lg font-bold text-grey-800">{value}</p>
      )}
      {children}
    </section>
  );
}
