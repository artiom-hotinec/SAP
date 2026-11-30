import clsx from 'clsx';
import type { HTMLAttributes } from 'react';
import type { PatientDto } from '@/shared/api';
import { formatDateUtc } from '@/shared/lib';
import { UiReadonlyField } from '@/shared/ui/ui-readonly-field';

export interface PatientDeviceProps extends HTMLAttributes<HTMLElement> {
  patient: PatientDto;
}

const yesNo = (value: boolean | undefined) =>
  value === undefined ? '--' : value ? 'Yes' : 'No';

const date = (value: string | null | undefined) =>
  value ? formatDateUtc(value) : '--';

const withUnit = (value: number | null | undefined, unit: string) =>
  value == null ? '--' : `${value}${unit}`;

/** Assigned device and clinical (mask fitting, sleep study) details. */
export function PatientDevice({
  patient,
  className,
  ...props
}: PatientDeviceProps) {
  const { device, clinicalInfo: info } = patient;

  return (
    <section
      aria-label="Device and clinical info"
      className={clsx(
        'grid grid-cols-3 gap-x-9 gap-y-6.5 rounded-lg border border-grey-500 bg-white px-6 py-6',
        className,
      )}
      {...props}
    >
      <UiReadonlyField
        label="Device ID"
        value={device?.deviceId ?? '--'}
        wrap
      />
      <UiReadonlyField
        label="Last Connected On"
        value={date(device?.lastConnectedAt)}
      />
      <UiReadonlyField
        label="Prescribed Pressure"
        value={
          info?.prescribedPressure == null
            ? '--'
            : `${info.prescribedPressure.toFixed(1)} cm H2O`
        }
      />
      <UiReadonlyField label="Mask Fitting?" value={yesNo(info?.maskFitting)} />
      <UiReadonlyField
        label="Date of Mask Fitting"
        value={date(info?.maskFittingDate)}
      />
      <div aria-hidden="true" />
      <UiReadonlyField label="Sleep Study?" value={yesNo(info?.sleepStudy)} />
      <UiReadonlyField
        label="Date of Sleep Study"
        value={date(info?.sleepStudyDate)}
      />
      <UiReadonlyField
        label="At Home Sleep Study?"
        value={yesNo(info?.atHomeStudy)}
      />
      <UiReadonlyField
        label="Blood Oxygen (%)"
        value={withUnit(info?.sleepStudyBloodOxygenPct, '%')}
      />
      <UiReadonlyField
        label="Heart Rate (BPM)"
        value={withUnit(info?.sleepStudyHeartRateBpm, ' BPM')}
      />
      <UiReadonlyField
        label="Snoring (Hours)"
        value={withUnit(info?.sleepStudySnoringHours, ' Hours')}
      />
    </section>
  );
}
