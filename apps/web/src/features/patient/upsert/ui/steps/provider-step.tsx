import { Controller, useWatch } from 'react-hook-form';
import { useProvidersQuery } from '@/entities/provider';
import { UiDateSelect } from '@/shared/ui/ui-date-select';
import { UiDropdown } from '@/shared/ui/ui-dropdown';
import { UiRadioGroup } from '@/shared/ui/ui-radio-group';
import { validateDateWhen, validateOptionalDate } from '../../model/validation';
import type { PatientStepProps } from './types';

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export function ProviderStep({ form }: PatientStepProps) {
  const { control, getValues, setValue, clearErrors } = form;
  const maskFitting = useWatch({ control, name: 'maskFitting' });
  const { data: providers = [] } = useProvidersQuery();

  const options = [
    { value: '', label: 'Me (signed-in provider)' },
    ...providers.map((provider) => ({
      value: provider.id,
      label: provider.providerName,
    })),
  ];

  return (
    <div className="flex flex-col gap-5">
      <Controller
        control={control}
        name="providerId"
        render={({ field }) => (
          <UiDropdown
            label="Patient’s Provider"
            options={options}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
      <Controller
        control={control}
        name="lastAppointment"
        rules={{ validate: validateOptionalDate }}
        render={({ field, fieldState }) => (
          <UiDateSelect
            label="Date of Last Appointment"
            value={field.value}
            onChange={field.onChange}
            error={fieldState.error?.message}
            yearFrom={new Date().getFullYear() - 10}
          />
        )}
      />
      <Controller
        control={control}
        name="maskFitting"
        render={({ field }) => (
          <UiRadioGroup
            label="Had Mask Fitting?"
            options={YES_NO}
            value={field.value ? 'yes' : 'no'}
            onChange={(value) => {
              field.onChange(value === 'yes');
              if (value === 'no') setValue('maskFittingDate', '');
              clearErrors('maskFittingDate');
            }}
          />
        )}
      />
      {maskFitting && (
        <Controller
          control={control}
          name="maskFittingDate"
          rules={{
            validate: (value) =>
              validateDateWhen(getValues('maskFitting'), value),
          }}
          render={({ field, fieldState }) => (
            <UiDateSelect
              label="Date of Mask Fitting"
              value={field.value}
              onChange={field.onChange}
              error={fieldState.error?.message}
              yearFrom={new Date().getFullYear() - 10}
            />
          )}
        />
      )}
    </div>
  );
}
