import clsx from 'clsx';
import type { HTMLAttributes, ReactNode } from 'react';

export interface UiReadonlyFieldProps extends HTMLAttributes<HTMLDivElement> {
  label: string;
  value: ReactNode;
  /** Let a long value (e.g. a Device ID) wrap instead of being cut off. */
  wrap?: boolean;
}

/** Read-only label/value pair with an underline (details panels). Set width via `className`. */
export function UiReadonlyField({
  label,
  value,
  wrap,
  className,
  ...props
}: UiReadonlyFieldProps) {
  return (
    <div className={clsx('min-w-0', className)} {...props}>
      <p className="text-body-md font-bold whitespace-nowrap text-grey-700">
        {label}
      </p>
      <div
        className={clsx(
          'mt-3.75 min-h-5.5 border-b border-grey-500 pb-4 text-body-md leading-5.5 font-light text-grey-700',
          wrap ? 'break-all' : 'truncate',
        )}
      >
        {value}
      </div>
    </div>
  );
}
