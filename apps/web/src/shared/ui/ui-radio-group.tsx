'use client';

import clsx from 'clsx';
import { useId } from 'react';

export interface UiRadioOption {
  value: string;
  label: string;
}

export interface UiRadioGroupProps {
  label?: string;
  options: UiRadioOption[];
  value: string;
  onChange: (value: string) => void;
  /** Shown disabled and not editable (read-only views). */
  disabled?: boolean;
  className?: string;
}

/** Inline radio buttons (e.g. Yes / No) with an optional label above. */
export function UiRadioGroup({
  label,
  options,
  value,
  onChange,
  disabled,
  className,
}: UiRadioGroupProps) {
  const name = useId();

  return (
    <fieldset className={clsx('flex flex-col', className)} disabled={disabled}>
      {label && (
        <legend className="mb-1 text-body-sm font-light text-grey-500">
          {label}
        </legend>
      )}
      <div className="flex items-center gap-5">
        {options.map((option) => (
          <label
            key={option.value}
            className={clsx(
              'flex cursor-pointer items-center gap-2 text-body-md',
              option.value === value
                ? 'font-medium text-grey-800'
                : 'text-grey-700',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="size-4.5 accent-blue-600"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
