import { useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { getDeviceIdErrorMessage, parseDeviceId } from '@/entities/device';
import { useDeviceModelByGtinQuery } from '@/entities/device-model';
import { formatDateUtc } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiDropdown } from '@/shared/ui/ui-dropdown';
import { UiIconScan } from '@/shared/ui/icons/ui-icon-scan';
import { UiInput } from '@/shared/ui/ui-input';
import { PRESSURE_OPTIONS } from '../../config/pressure-options';
import { hasDevice } from '../../model/form-values';
import { validatePressureWhen } from '../../model/validation';
import type { PatientStepProps } from './types';

function ReadonlyRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-body-md leading-5.5 text-grey-500">{label}</p>
      <p className="min-h-10 truncate p-2.5 text-body-md text-grey-800">
        {value}
      </p>
    </div>
  );
}

/** Optional device: a "Scan / Enter manually" choice first, then the Device ID form. */
export function DeviceStep({ form }: PatientStepProps) {
  const {
    register,
    control,
    getValues,
    formState: { errors },
  } = form;
  const deviceId = useWatch({ control, name: 'deviceId' });
  const [manual, setManual] = useState(hasDevice(getValues('deviceId')));

  const parsed = parseDeviceId(deviceId);
  const modelQuery = useDeviceModelByGtinQuery(
    parsed.ok ? parsed.gtin : undefined,
  );
  const modelPreview = !parsed.ok
    ? '--'
    : modelQuery.isSuccess
      ? modelQuery.data.name
      : modelQuery.isPending
        ? '...'
        : modelQuery.error?.response?.status === 404
          ? 'Unknown model'
          : '--';
  const manufactureDate = parsed.ok
    ? formatDateUtc(parsed.productionDate)
    : '--';

  if (!manual) {
    return (
      <div className="mx-auto flex w-57 flex-col items-center gap-3 rounded-lg border border-dashed border-grey-500 px-6 py-9">
        <UiIconScan className="size-12 text-grey-700" />
        {/* Scanning isn't built yet. */}
        <UiButton
          variant="cancel"
          className="text-body-md"
          disabled
          title="Coming soon"
        >
          Scan KAM device
        </UiButton>
        <UiButton
          variant="link"
          className="text-body-md"
          onClick={() => setManual(true)}
        >
          Enter manually
        </UiButton>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <UiInput
        label="Device ID"
        autoComplete="off"
        spellCheck={false}
        error={errors.deviceId?.message}
        {...register('deviceId', {
          validate: (value) => {
            // Empty = no device.
            if (!value.trim()) return true;

            const result = parseDeviceId(value);

            return result.ok || getDeviceIdErrorMessage(result.reason);
          },
        })}
      />
      <ReadonlyRow label="Model" value={modelPreview} />
      <ReadonlyRow label="Date of Manufacture" value={manufactureDate} />
      <Controller
        control={control}
        name="prescribedPressure"
        rules={{
          validate: (value) =>
            validatePressureWhen(getValues('deviceId'), value),
        }}
        render={({ field, fieldState }) => (
          <div className="w-2/3">
            <UiDropdown
              label="Prescribed Pressure"
              placeholder="Select"
              options={PRESSURE_OPTIONS}
              value={field.value}
              onChange={field.onChange}
              error={fieldState.error?.message}
            />
          </div>
        )}
      />
    </div>
  );
}
