'use client';

import { useId } from 'react';
import { useForm } from 'react-hook-form';
import type { PatientDto } from '@/shared/api';
import { toFormValues } from './form-values';
import type { PatientFormValues } from './form-values';
import { GENERIC_ERROR_MESSAGE } from './use-patient-form';
import { mapPatientError } from './map-patient-error';
import { useSavePatient } from './use-save-patient';

/**
 * State of the inline edit mode of the patient page: one form with every field
 * (no steps). Mount it only while editing so each edit starts from the
 * patient's current values.
 */
export function usePatientEditForm({
  patient,
  onDone,
}: {
  patient: PatientDto;
  onDone: () => void;
}) {
  const formId = useId();
  const form = useForm<PatientFormValues>({
    mode: 'onChange',
    defaultValues: toFormValues(patient),
  });
  const { submit, isPending, error } = useSavePatient({
    patient,
    onSuccess: onDone,
  });

  const onSubmit = form.handleSubmit((values) =>
    submit(values, {
      onError: (submitError) => {
        const fieldError = mapPatientError(submitError);
        if (fieldError) {
          form.setError(fieldError.field, { message: fieldError.message });
        }
      },
    }),
  );

  return {
    form,
    formId,
    onSubmit,
    isPending,
    serverError:
      error && !mapPatientError(error) ? GENERIC_ERROR_MESSAGE : undefined,
  };
}
