'use client';

import clsx from 'clsx';
import { useId } from 'react';
import { UiDropdown } from '@/shared/ui/ui-dropdown';
import type { UiDropdownSize } from '@/shared/ui/ui-dropdown';

const FEET = Array.from({ length: 9 }, (_, i) => ({
  value: String(i + 1),
  label: `${i + 1}'`,
}));
const INCHES = Array.from({ length: 12 }, (_, i) => ({
  value: String(i),
  label: `${i}"`,
}));

export interface PatientHeightFieldProps {
  feet: string;
  inches: string;
  onFeetChange: (value: string) => void;
  onInchesChange: (value: string) => void;
  /** Validation message for the combined height. */
  error?: string;
  label?: string;
  size?: UiDropdownSize;
  className?: string;
}

/** Height as feet + inches dropdowns; use `toHeightIn` to get the inches the API takes. */
export function PatientHeightField({
  feet,
  inches,
  onFeetChange,
  onInchesChange,
  error,
  label = 'Height',
  size = 'md',
  className,
}: PatientHeightFieldProps) {
  const labelId = useId();

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className={clsx('flex flex-col', className)}
    >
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
      <div className="flex items-start gap-3">
        <div className="w-24">
          <UiDropdown
            aria-label="Height, feet"
            size={size}
            placeholder="Ft."
            options={FEET}
            value={feet}
            onChange={onFeetChange}
          />
        </div>
        <div className="w-24">
          <UiDropdown
            aria-label="Height, inches"
            size={size}
            placeholder="In."
            options={INCHES}
            value={inches}
            onChange={onInchesChange}
          />
        </div>
      </div>
      {error && <p className="mt-1 text-body-sm text-red-400">{error}</p>}
    </div>
  );
}
