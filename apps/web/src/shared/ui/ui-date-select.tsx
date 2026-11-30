'use client';

import clsx from 'clsx';
import { useId, useState } from 'react';
import { UiDropdown } from './ui-dropdown';
import type { UiDropdownSize } from './ui-dropdown';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_OPTIONS = MONTHS.map((label, index) => ({
  value: String(index + 1).padStart(2, '0'),
  label,
}));

const pad = (n: number | string) => String(n).padStart(2, '0');

const daysIn = (month: string, year: string) =>
  // Leap years matter only for February; without a year assume a leap one.
  new Date(Number(year || 2000), Number(month), 0).getDate();

interface Parts {
  month: string;
  day: string;
  year: string;
}

const split = (value: string): Parts => {
  const [year = '', month = '', day = ''] = value.split('-');

  return { year, month, day };
};

export interface UiDateSelectProps {
  /** `YYYY-MM-DD`, or '' while any of the three parts is missing. */
  value: string;
  /** Called with `YYYY-MM-DD` once all three parts are chosen, otherwise ''. */
  onChange: (value: string) => void;
  label?: string;
  error?: string;
  size?: UiDropdownSize;
  /** Newest year offered; default: this year. */
  yearTo?: number;
  /** Oldest year offered; default: 1900. */
  yearFrom?: number;
  className?: string;
}

/** Month / Day / Year dropdowns that edit one `YYYY-MM-DD` string. */
export function UiDateSelect({
  value,
  onChange,
  label,
  error,
  size = 'md',
  yearTo = new Date().getFullYear(),
  yearFrom = 1900,
  className,
}: UiDateSelectProps) {
  const labelId = useId();
  const [parts, setParts] = useState<Parts>(() => split(value));
  const [lastValue, setLastValue] = useState(value);

  // A value that changed from outside (e.g. a form reset) replaces what is shown.
  if (value !== lastValue) {
    setLastValue(value);
    if (value !== '') setParts(split(value));
  }

  const update = (patch: Partial<Parts>) => {
    const next = { ...parts, ...patch };

    // Keep the day valid after a month or year change (Feb 30 -> Feb 28/29).
    if (next.month && next.day) {
      const max = daysIn(next.month, next.year);

      if (Number(next.day) > max) next.day = pad(max);
    }
    setParts(next);

    const complete = next.year && next.month && next.day;
    const result = complete ? `${next.year}-${next.month}-${next.day}` : '';

    setLastValue(result);
    onChange(result);
  };

  const dayCount = parts.month ? daysIn(parts.month, parts.year) : 31;
  const dayOptions = Array.from({ length: dayCount }, (_, index) => ({
    value: pad(index + 1),
    label: String(index + 1),
  }));
  const yearOptions = Array.from(
    { length: Math.max(yearTo - yearFrom + 1, 0) },
    (_, index) => ({
      value: String(yearTo - index),
      label: String(yearTo - index),
    }),
  );

  return (
    <div
      role="group"
      aria-labelledby={label ? labelId : undefined}
      className={clsx('flex w-full flex-col', className)}
    >
      {label && (
        <span
          id={labelId}
          className={clsx(
            'text-grey-500',
            size === 'md'
              ? 'text-body-md leading-5.5'
              : 'mb-1 text-body-sm font-light',
          )}
        >
          {label}
        </span>
      )}
      <div className="grid grid-cols-[180fr_92fr_118fr] items-start gap-3">
        <UiDropdown
          aria-label={`${label ?? 'Date'}: month`}
          size={size}
          placeholder="Month"
          options={MONTH_OPTIONS}
          value={parts.month}
          onChange={(month) => update({ month })}
        />
        <UiDropdown
          aria-label={`${label ?? 'Date'}: day`}
          size={size}
          placeholder="Day"
          options={dayOptions}
          value={parts.day}
          onChange={(day) => update({ day })}
        />
        <UiDropdown
          aria-label={`${label ?? 'Date'}: year`}
          size={size}
          placeholder="Year"
          options={yearOptions}
          value={parts.year}
          onChange={(year) => update({ year })}
        />
      </div>
      {error && <p className="mt-1 text-body-sm text-red-400">{error}</p>}
    </div>
  );
}
