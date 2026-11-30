import { Controller, useWatch } from 'react-hook-form';
import {
  PatientHeightField,
  validateEmail,
  validateFirstName,
  validateHeight,
  validateLastName,
  validatePhone,
  validateWeight,
} from '@/entities/patient';
import { Sex } from '@/shared/api';
import { UiDateSelect } from '@/shared/ui/ui-date-select';
import { UiDropdown } from '@/shared/ui/ui-dropdown';
import { UiInput } from '@/shared/ui/ui-input';
import { validateDob } from '../../model/validation';
import type { PatientStepProps } from './types';

const SEX_OPTIONS = [
  { value: Sex.FEMALE, label: 'Female' },
  { value: Sex.MALE, label: 'Male' },
  { value: Sex.OTHER, label: 'Other' },
];

export function PersonalInfoStep({ form }: PatientStepProps) {
  const {
    register,
    control,
    getValues,
    setValue,
    trigger,
    formState: { errors },
  } = form;
  const [feet, inches] = useWatch({
    control,
    name: ['heightFeet', 'heightInches'],
  });

  // Height is two dropdowns but one rule: the error lives on `heightFeet`.
  register('heightFeet', {
    validate: () =>
      validateHeight(getValues('heightFeet'), getValues('heightInches')),
  });
  register('heightInches');

  const setHeight = (field: 'heightFeet' | 'heightInches', value: string) => {
    setValue(field, value);
    void trigger('heightFeet');
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-4">
        <UiInput
          label="First name"
          placeholder="Patient’s first name"
          autoComplete="off"
          error={errors.firstName?.message}
          {...register('firstName', { validate: validateFirstName })}
        />
        <UiInput
          label="Last name"
          placeholder="Patient’s last name"
          autoComplete="off"
          error={errors.lastName?.message}
          {...register('lastName', { validate: validateLastName })}
        />
      </div>
      <Controller
        control={control}
        name="dob"
        rules={{ validate: (value) => validateDob(value) }}
        render={({ field, fieldState }) => (
          <UiDateSelect
            label="Date of Birth"
            value={field.value}
            onChange={field.onChange}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="sex"
        render={({ field }) => (
          <div className="w-40">
            <UiDropdown
              label="Sex"
              placeholder="Select"
              options={SEX_OPTIONS}
              value={field.value}
              onChange={field.onChange}
            />
          </div>
        )}
      />
      <div className="flex items-start gap-4">
        <PatientHeightField
          feet={feet}
          inches={inches}
          onFeetChange={(value) => setHeight('heightFeet', value)}
          onInchesChange={(value) => setHeight('heightInches', value)}
          error={errors.heightFeet?.message}
        />
        <div className="w-37">
          <UiInput
            label="Weight"
            suffix="lbs."
            inputMode="numeric"
            autoComplete="off"
            error={errors.weightLb?.message}
            {...register('weightLb', { validate: validateWeight })}
          />
        </div>
      </div>
      <UiInput
        label="Email address"
        type="email"
        placeholder="Patient’s email address"
        autoComplete="off"
        error={errors.email?.message}
        {...register('email', { validate: validateEmail })}
      />
      <div className="w-2/3">
        <UiInput
          label="Phone number"
          placeholder="Patient’s phone number"
          autoComplete="off"
          inputMode="tel"
          error={errors.phone?.message}
          {...register('phone', { validate: validatePhone })}
        />
      </div>
    </div>
  );
}
