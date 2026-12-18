'use client';

import Image from 'next/image';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  useTwoFactorEnableMutation,
  useTwoFactorSetupMutation,
} from '@/entities/user';
import type { SetupResponseDto } from '@/shared/api';
import { getThrottleMessage } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiDrawer } from '@/shared/ui/ui-drawer';
import { UiInput } from '@/shared/ui/ui-input';
import {
  GENERIC_ERROR_MESSAGE,
  INVALID_CODE_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
  formatSecret,
  isInvalidCode,
  isWrongPassword,
  normalizeCode,
  validatePassword,
  validateTotpCode,
} from '../model/validation';
import { RecoveryCodesPanel } from './recovery-codes-panel';

export interface EnableTwoFactorDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Called after the user confirmed the recovery codes; 2FA is on by then. */
  onDone: () => void;
}

/**
 * Password, then QR + first code, then the recovery codes (shown once).
 * Mount it only while it is open: the secret and the codes die with it.
 */
export function EnableTwoFactorDrawer({
  open,
  onClose,
  onDone,
}: EnableTwoFactorDrawerProps) {
  const formId = useId();
  const [setup, setSetup] = useState<SetupResponseDto | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const passwordForm = useForm<{ password: string }>({
    defaultValues: { password: '' },
  });
  const codeForm = useForm<{ code: string }>({ defaultValues: { code: '' } });

  const setupMutation = useTwoFactorSetupMutation({
    onSuccess: (data) => {
      setSetup(data);
      // The password is not needed any more.
      passwordForm.reset();
    },
  });
  const enableMutation = useTwoFactorEnableMutation({
    onSuccess: (data) => {
      setRecoveryCodes(data.recoveryCodes);
      setSetup(null);
      codeForm.reset();
    },
  });

  const step = recoveryCodes ? 'codes' : setup ? 'code' : 'password';
  const pending = setupMutation.isPending || enableMutation.isPending;

  const passwordError = isWrongPassword(setupMutation.error)
    ? WRONG_PASSWORD_MESSAGE
    : undefined;
  const codeError = isInvalidCode(enableMutation.error)
    ? INVALID_CODE_MESSAGE
    : undefined;
  const failure =
    step === 'password' ? setupMutation.error : enableMutation.error;
  const serverError =
    failure && !passwordError && !codeError
      ? (getThrottleMessage(failure) ?? GENERIC_ERROR_MESSAGE)
      : undefined;

  const submitPassword = passwordForm.handleSubmit(({ password }) =>
    setupMutation.mutate({ password }),
  );
  const submitCode = codeForm.handleSubmit(({ code }) =>
    enableMutation.mutate({ code: normalizeCode(code) }),
  );

  return (
    <UiDrawer
      open={open}
      title="Enable two-factor authentication"
      // Escape or a click outside must not throw the recovery codes away.
      onClose={step === 'codes' ? () => undefined : onClose}
      footer={
        step === 'codes' ? undefined : (
          <>
            {serverError && (
              <p role="alert" className="mb-3 text-body-sm text-red-400">
                {serverError}
              </p>
            )}
            <div className="flex items-center justify-end gap-10">
              <UiButton variant="cancel" onClick={onClose}>
                Cancel
              </UiButton>
              <UiButton
                type="submit"
                form={formId}
                className="w-32.5"
                disabled={pending}
                aria-busy={pending}
              >
                {step === 'password' ? 'Continue' : 'Enable'}
              </UiButton>
            </div>
          </>
        )
      }
    >
      {step === 'password' && (
        <form id={formId} noValidate onSubmit={submitPassword}>
          <p className="text-body-lg text-grey-700">
            Confirm your password to start. You will need an authenticator app
            on your phone.
          </p>
          <div className="mt-6">
            <UiInput
              type="password"
              size="sm"
              label="Password"
              autoComplete="current-password"
              error={
                passwordForm.formState.errors.password?.message ?? passwordError
              }
              {...passwordForm.register('password', {
                validate: validatePassword,
                onChange: () => setupMutation.reset(),
              })}
            />
          </div>
        </form>
      )}
      {step === 'code' && setup && (
        <form id={formId} noValidate onSubmit={submitCode}>
          <p className="text-body-lg text-grey-700">
            Scan the QR code with your authenticator app, then enter the 6-digit
            code it shows.
          </p>
          <Image
            unoptimized
            src={setup.qrDataUrl}
            alt="QR code for your authenticator app"
            width={192}
            height={192}
            className="mx-auto mt-6"
          />
          <p className="mt-4 text-body-sm text-grey-700">
            Cannot scan? Enter this key by hand:
          </p>
          <p className="mt-1 font-mono text-body-md break-all text-grey-800 select-all">
            {formatSecret(setup.secret)}
          </p>
          <div className="mt-6">
            <UiInput
              type="text"
              size="sm"
              label="Authentication code"
              placeholder="123456"
              autoComplete="one-time-code"
              inputMode="numeric"
              error={codeForm.formState.errors.code?.message ?? codeError}
              {...codeForm.register('code', {
                validate: validateTotpCode,
                onChange: () => enableMutation.reset(),
              })}
            />
          </div>
        </form>
      )}
      {step === 'codes' && recoveryCodes && (
        <RecoveryCodesPanel codes={recoveryCodes} onDone={onDone} />
      )}
    </UiDrawer>
  );
}
