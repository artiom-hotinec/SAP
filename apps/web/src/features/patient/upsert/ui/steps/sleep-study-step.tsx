import { Controller, useWatch } from 'react-hook-form';
import { UiDateSelect } from '@/shared/ui/ui-date-select';
import { UiInput } from '@/shared/ui/ui-input';
import { UiRadioGroup } from '@/shared/ui/ui-radio-group';
import {
  validateDateWhen,
  validateNumberInRange,
} from '../../model/validation';
import type { PatientStepProps } from './types';

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export function SleepStudyStep({ form }: PatientStepProps) {
  const {
    register,
    control,
    getValues,
    setValue,
    clearErrors,
    formState: { errors },
  } = form;
  const sleepStudy = useWatch({ control, name: 'sleepStudy' });

  return (
    <div className="flex flex-col gap-5">
      <Controller
        control={control}
        name="sleepStudy"
        render={({ field }) => (
          <UiRadioGroup
            label="Had Sleep Study?"
            options={YES_NO}
            value={field.value ? 'yes' : 'no'}
            onChange={(value) => {
              field.onChange(value === 'yes');
              if (value === 'no') setValue('sleepStudyDate', '');
              clearErrors('sleepStudyDate');
            }}
          />
        )}
      />
      {sleepStudy && (
        <>
          <Controller
            control={control}
            name="sleepStudyDate"
            rules={{
              validate: (value) =>
                validateDateWhen(getValues('sleepStudy'), value),
            }}
            render={({ field, fieldState }) => (
              <UiDateSelect
                label="Date of Sleep Study"
                value={field.value}
                onChange={field.onChange}
                error={fieldState.error?.message}
                yearFrom={new Date().getFullYear() - 10}
              />
            )}
          />
          <Controller
            control={control}
            name="atHomeStudy"
            render={({ field }) => (
              <UiRadioGroup
                label="At Home Sleep Study?"
                options={YES_NO}
                value={field.value ? 'yes' : 'no'}
                onChange={(value) => field.onChange(value === 'yes')}
              />
            )}
          />
          <div className="grid grid-cols-2 items-start gap-4">
            <UiInput
              label="Blood Oxygen Level (%)"
              placeholder="ex: 90"
              inputMode="decimal"
              autoComplete="off"
              error={errors.sleepStudyBloodOxygenPct?.message}
              {...register('sleepStudyBloodOxygenPct', {
                validate: (value) =>
                  validateNumberInRange(value, { min: 0, max: 100 }),
              })}
            />
            <UiInput
              label="Heart Rate (BPM)"
              placeholder="ex: 56"
              inputMode="numeric"
              autoComplete="off"
              error={errors.sleepStudyHeartRateBpm?.message}
              {...register('sleepStudyHeartRateBpm', {
                validate: (value) =>
                  validateNumberInRange(value, {
                    min: 0,
                    max: 300,
                    integer: true,
                  }),
              })}
            />
          </div>
          <UiInput
            label="Apneas (hours snoring)"
            placeholder="ex: 3"
            inputMode="decimal"
            autoComplete="off"
            error={errors.sleepStudySnoringHours?.message}
            {...register('sleepStudySnoringHours', {
              validate: (value) =>
                validateNumberInRange(value, { min: 0, max: 24 }),
            })}
          />
          <p className="mt-3 text-body-md leading-5.5 text-grey-700">
            You’ll be able to upload the patient’s sleep study record after the
            patient profile has been created.
          </p>
        </>
      )}
    </div>
  );
}
