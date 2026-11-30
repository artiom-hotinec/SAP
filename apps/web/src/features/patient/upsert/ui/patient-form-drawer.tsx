'use client';

import { useId } from 'react';
import { UiButton } from '@/shared/ui/ui-button';
import { UiDrawer } from '@/shared/ui/ui-drawer';
import { UiStepper } from '@/shared/ui/ui-stepper';
import { PATIENT_FORM_STEPS } from '../config/steps';
import { usePatientForm } from '../model/use-patient-form';
import { AddressStep } from './steps/address-step';
import { DeviceStep } from './steps/device-step';
import { PersonalInfoStep } from './steps/personal-info-step';
import { ProviderStep } from './steps/provider-step';
import { SleepStudyStep } from './steps/sleep-study-step';

export interface PatientFormDrawerProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Mount it only while it is open: the form state lives here, so each mount
 * starts from an empty form (or the patient's values).
 */
export function PatientFormDrawer({ open, onClose }: PatientFormDrawerProps) {
  const formId = useId();
  const {
    form,
    step,
    isLastStep,
    canGoBack,
    back,
    onSubmit,
    isPending,
    serverError,
  } = usePatientForm({ onDone: onClose });

  return (
    <UiDrawer
      open={open}
      title="New Patient"
      onClose={onClose}
      stepper={
        <UiStepper
          steps={PATIENT_FORM_STEPS}
          current={step}
          aria-label={`Step ${step} of ${PATIENT_FORM_STEPS}`}
        />
      }
      footer={
        <>
          {serverError && (
            <p role="alert" className="mb-3 text-body-sm text-red-400">
              {serverError}
            </p>
          )}
          <div className="flex items-center">
            {canGoBack && (
              <UiButton variant="link" className="w-16" onClick={back}>
                Back
              </UiButton>
            )}
            <div className="ml-auto flex items-center gap-10">
              <UiButton variant="cancel" onClick={onClose}>
                Cancel
              </UiButton>
              <UiButton
                type="submit"
                form={formId}
                className="w-32.5"
                disabled={isPending}
              >
                {isLastStep ? 'Save' : 'Next'}
              </UiButton>
            </div>
          </div>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit}>
        {step === 1 && <PersonalInfoStep form={form} />}
        {step === 2 && <AddressStep form={form} />}
        {step === 3 && <ProviderStep form={form} />}
        {step === 4 && <SleepStudyStep form={form} />}
        {step === 5 && <DeviceStep form={form} />}
      </form>
    </UiDrawer>
  );
}
