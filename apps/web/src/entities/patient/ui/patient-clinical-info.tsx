import clsx from 'clsx';
import type { HTMLAttributes } from 'react';
import type { PatientDto } from '@/shared/api';
import { formatDateUtc } from '@/shared/lib';
import { UiReadonlyField } from '@/shared/ui/ui-readonly-field';

export interface PatientClinicalInfoProps extends HTMLAttributes<HTMLElement> {
  patient: PatientDto;
}

/** Provider and last appointment card. */
export function PatientClinicalInfo({
  patient,
  className,
  ...props
}: PatientClinicalInfoProps) {
  const lastAppointment =
    patient.clinicalInfo?.lastAppointment ?? patient.lastAppointment;

  return (
    <section
      aria-label="Provider"
      className={clsx(
        'flex gap-20.75 rounded-lg border border-grey-500 bg-white px-6 py-6',
        className,
      )}
      {...props}
    >
      <UiReadonlyField
        label="Patient's Provider"
        value={patient.providerName || '--'}
        className="w-55"
      />
      <UiReadonlyField
        label="Last Appointment"
        value={lastAppointment ? formatDateUtc(lastAppointment) : '--'}
        className="w-55"
      />
    </section>
  );
}
