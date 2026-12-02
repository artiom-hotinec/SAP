import type { MetricStatus } from '@/shared/api';
import { UiIconInfo } from '@/shared/ui/icons/ui-icon-info';
import { UiStatusSmiley } from '@/shared/ui/ui-status-smiley';

interface MetricCardProps {
  title: string;
  icon: React.ReactNode;
  info: string;
  value: string;
  /** Small text after the headline value, e.g. "on average". */
  caption?: string;
  status: MetricStatus | null;
  children?: React.ReactNode;
  /** Skip the headline value (the chart carries the values). */
  hideValue?: boolean;
}

/** Card for one metric: icon, title with info icon, status badge, headline value and an optional chart. */
export function MetricCard({
  title,
  icon,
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
      className="relative flex flex-col gap-4 rounded-lg bg-white p-4"
    >
      <header className="flex items-center gap-2.5">
        <span className="size-6 shrink-0 text-blue-300">{icon}</span>
        <h3 className="text-body-lg font-bold text-blue-300">{title}</h3>
        <span
          role="img"
          aria-label={info}
          title={info}
          className="text-grey-700"
        >
          <UiIconInfo className="size-6" />
        </span>
      </header>
      {status && (
        <UiStatusSmiley status={status} className="absolute right-4 top-3" />
      )}
      {!hideValue && (
        <p className="flex items-center gap-2 pl-1 text-grey-700">
          <span className="text-h2">{value}</span>
          {caption && <span className="text-body-md">{caption}</span>}
        </p>
      )}
      {children}
    </section>
  );
}
