'use client';

import { Controller, useWatch } from 'react-hook-form';
import type { UseFormReturn } from 'react-hook-form';
import {
  PatientHeightField,
  validateAddress,
  validateCity,
  validateEmail,
  validateFirstName,
  validateHeight,
  validateLastName,
  validatePhone,
  validateState,
  validateWeight,
  validateZip,
} from '@/entities/patient';
import { useProvidersQuery } from '@/entities/provider';
import { Sex } from '@/shared/api';
import { US_STATES } from '@/shared/config';
import { UiDateSelect } from '@/shared/ui/ui-date-select';
import { UiDropdown } from '@/shared/ui/ui-dropdown';
import { UiInput } from '@/shared/ui/ui-input';
import { UiRadioGroup } from '@/shared/ui/ui-radio-group';
import { hasDevice } from '../model/form-values';
import type { PatientFormValues } from '../model/form-values';
import {
  validateDateWhen,
  validateDob,
  validateNumberInRange,
  validateOptionalDate,
  validatePressureWhen,
} from '../model/validation';
import { PRESSURE_OPTIONS } from '../config/pressure-options';

const SEX_OPTIONS = [
  { value: Sex.FEMALE, label: 'Female' },
  { value: Sex.MALE, label: 'Male' },
  { value: Sex.OTHER, label: 'Other' },
];

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

const CARD = 'rounded-lg border border-grey-500 bg-white px-6 py-6';
const LAST_YEARS = 10;

export interface PatientEditCardsProps {
  form: UseFormReturn<PatientFormValues>;
  /** The photo (avatar + its control), shown in the profile card. */
  avatar: React.ReactNode;
}

/** The three editable cards of the patient page: profile, provider, device and clinical info. */
export function PatientEditCards({ form, avatar }: PatientEditCardsProps) {
  return (
    <>
      <ProfileCard form={form} avatar={avatar} />
      <ProviderCard form={form} />
      <MedicalCard form={form} />
    </>
  );
}

function ProfileCard({ form, avatar }: PatientEditCardsProps) {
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

  register('heightFeet', {
    validate: () =>
      validateHeight(getValues('heightFeet'), getValues('heightInches')),
  });
  register('heightInches');

  const setHeight = (field: 'heightFeet' | 'heightInches', value: string) => {
    setValue(field, value, { shouldDirty: true });
    void trigger('heightFeet');
  };

  return (
    <section aria-label="Patient profile" className={`${CARD} flex gap-18.5`}>
      <div className="relative size-18.5 shrink-0">{avatar}</div>
      <div className="grid grid-cols-[repeat(2,220px)] items-start gap-x-6 gap-y-3">
        <UiInput
          size="sm"
          label="First Name"
          autoComplete="off"
          error={errors.firstName?.message}
          {...register('firstName', { validate: validateFirstName })}
        />
        <UiInput
          size="sm"
          label="Last Name"
          autoComplete="off"
          error={errors.lastName?.message}
          {...register('lastName', { validate: validateLastName })}
        />
        <Controller
          control={control}
          name="dob"
          rules={{ validate: (value) => validateDob(value) }}
          render={({ field, fieldState }) => (
            <UiDateSelect
              size="xs"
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
            <UiDropdown
              size="xs"
              label="Sex"
              placeholder="Select"
              options={SEX_OPTIONS}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <PatientHeightField
          size="xs"
          feet={feet}
          inches={inches}
          onFeetChange={(value) => setHeight('heightFeet', value)}
          onInchesChange={(value) => setHeight('heightInches', value)}
          error={errors.heightFeet?.message}
        />
        <UiInput
          size="sm"
          label="Weight"
          suffix="lbs"
          inputMode="numeric"
          autoComplete="off"
          error={errors.weightLb?.message}
          {...register('weightLb', { validate: validateWeight })}
        />
        <UiInput
          size="sm"
          label="Email Address"
          type="email"
          autoComplete="off"
          error={errors.email?.message}
          {...register('email', { validate: validateEmail })}
        />
        <UiInput
          size="sm"
          label="Phone Number"
          inputMode="tel"
          autoComplete="off"
          error={errors.phone?.message}
          {...register('phone', { validate: validatePhone })}
        />
        <UiInput
          size="sm"
          label="Address"
          autoComplete="off"
          error={errors.address?.message}
          {...register('address', { validate: validateAddress })}
        />
        <div aria-hidden="true" />
        <UiInput
          size="sm"
          label="Unit/Suite"
          autoComplete="off"
          {...register('unit')}
        />
        <UiInput
          size="sm"
          label="City"
          autoComplete="off"
          error={errors.city?.message}
          {...register('city', { validate: validateCity })}
        />
        <Controller
          control={control}
          name="state"
          rules={{ validate: validateState }}
          render={({ field, fieldState }) => (
            <UiDropdown
              size="xs"
              label="State"
              placeholder="Select"
              options={US_STATES}
              value={field.value}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          )}
        />
        <UiInput
          size="sm"
          label="Zip Code"
          inputMode="numeric"
          autoComplete="off"
          error={errors.zip?.message}
          {...register('zip', { validate: validateZip })}
        />
      </div>
    </section>
  );
}

function ProviderCard({ form }: { form: UseFormReturn<PatientFormValues> }) {
  const { control } = form;
  const { data: providers = [] } = useProvidersQuery();
  const options = [
    { value: '', label: 'Me (signed-in provider)' },
    ...providers.map((provider) => ({
      value: provider.id,
      label: provider.providerName,
    })),
  ];

  return (
    <section aria-label="Provider" className={`${CARD} flex items-start gap-6`}>
      <div className="w-55">
        <Controller
          control={control}
          name="providerId"
          render={({ field }) => (
            <UiDropdown
              size="xs"
              label="Patient’s Provider"
              options={options}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      </div>
      <div className="w-55">
        <Controller
          control={control}
          name="lastAppointment"
          rules={{ validate: validateOptionalDate }}
          render={({ field, fieldState }) => (
            <UiDateSelect
              size="xs"
              label="Last Appointment"
              value={field.value}
              onChange={field.onChange}
              error={fieldState.error?.message}
              yearFrom={new Date().getFullYear() - LAST_YEARS}
            />
          )}
        />
      </div>
    </section>
  );
}

function MedicalCard({ form }: { form: UseFormReturn<PatientFormValues> }) {
  const {
    register,
    control,
    getValues,
    setValue,
    clearErrors,
    formState: { errors },
  } = form;
  const [maskFitting, sleepStudy, deviceId] = useWatch({
    control,
    name: ['maskFitting', 'sleepStudy', 'deviceId'],
  });
  const yearFrom = new Date().getFullYear() - LAST_YEARS;

  return (
    <section
      aria-label="Device and clinical info"
      className={`${CARD} grid grid-cols-3 items-start gap-x-6 gap-y-3`}
    >
      <UiInput
        size="sm"
        label="Device ID"
        autoComplete="off"
        spellCheck={false}
        error={errors.deviceId?.message}
        {...register('deviceId', {
          onChange: (event) => {
            if (!hasDevice(event.target.value)) {
              setValue('prescribedPressure', '');
              clearErrors('prescribedPressure');
            }
          },
        })}
      />
      <div aria-hidden="true" />
      <Controller
        control={control}
        name="prescribedPressure"
        rules={{
          validate: (value) =>
            validatePressureWhen(getValues('deviceId'), value),
        }}
        render={({ field, fieldState }) => (
          <UiDropdown
            size="xs"
            label="Prescribed Pressure"
            placeholder="Select"
            options={PRESSURE_OPTIONS}
            value={field.value}
            onChange={field.onChange}
            error={fieldState.error?.message}
            disabled={!hasDevice(deviceId)}
          />
        )}
      />
      <Controller
        control={control}
        name="maskFitting"
        render={({ field }) => (
          <UiRadioGroup
            label="Mask Fitting?"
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
      {maskFitting ? (
        <Controller
          control={control}
          name="maskFittingDate"
          rules={{
            validate: (value) =>
              validateDateWhen(getValues('maskFitting'), value),
          }}
          render={({ field, fieldState }) => (
            <UiDateSelect
              size="xs"
              label="Date of Mask Fitting"
              value={field.value}
              onChange={field.onChange}
              error={fieldState.error?.message}
              yearFrom={yearFrom}
              className="col-span-2"
            />
          )}
        />
      ) : (
        <div aria-hidden="true" className="col-span-2" />
      )}
      <Controller
        control={control}
        name="sleepStudy"
        render={({ field }) => (
          <UiRadioGroup
            label="Sleep Study?"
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
      {sleepStudy ? (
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
                size="xs"
                label="Date of Sleep Study"
                value={field.value}
                onChange={field.onChange}
                error={fieldState.error?.message}
                yearFrom={yearFrom}
                className="col-span-2"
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
                className="col-span-3"
              />
            )}
          />
          <UiInput
            size="sm"
            label="Blood Oxygen (%)"
            inputMode="decimal"
            autoComplete="off"
            error={errors.sleepStudyBloodOxygenPct?.message}
            {...register('sleepStudyBloodOxygenPct', {
              validate: (value) =>
                validateNumberInRange(value, { min: 0, max: 100 }),
            })}
          />
          <UiInput
            size="sm"
            label="Heart Rate (BPM)"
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
          <UiInput
            size="sm"
            label="Snoring (Hours)"
            inputMode="decimal"
            autoComplete="off"
            error={errors.sleepStudySnoringHours?.message}
            {...register('sleepStudySnoringHours', {
              validate: (value) =>
                validateNumberInRange(value, { min: 0, max: 24 }),
            })}
          />
        </>
      ) : (
        <div aria-hidden="true" className="col-span-2" />
      )}
    </section>
  );
}
