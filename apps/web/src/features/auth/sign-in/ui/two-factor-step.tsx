'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { getThrottleMessage } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiInput } from '@/shared/ui/ui-input';
import {
  GENERIC_ERROR_MESSAGE,
  INVALID_2FA_CODE_MESSAGE,
  isChallengeLost,
  isInvalidTwoFactorCode,
  useTwoFactorSignIn,
} from '../model/use-sign-in';
import { normalizeCode, validateCode } from '../model/validation';
import type { CodeKind, TwoFactorValues } from '../model/validation';

export interface TwoFactorStepProps {
  /** Back to the password step (also used when the challenge is gone). */
  onBack: (notice?: 'sign-in-again') => void;
}

export function TwoFactorStep({ onBack }: TwoFactorStepProps) {
  const [kind, setKind] = useState<CodeKind>('totp');
  const {
    register,
    handleSubmit,
    reset: resetForm,
    formState: { errors },
  } = useForm<TwoFactorValues>({ defaultValues: { code: '' } });
  const {
    mutate,
    isPending,
    error,
    reset: resetMutation,
  } = useTwoFactorSignIn();

  const codeError = isInvalidTwoFactorCode(error)
    ? INVALID_2FA_CODE_MESSAGE
    : undefined;
  const otherError =
    error && !codeError
      ? (getThrottleMessage(error) ?? GENERIC_ERROR_MESSAGE)
      : undefined;

  const onSubmit = handleSubmit(({ code }) =>
    mutate(
      { code: normalizeCode(code, kind) },
      {
        onError: (failure) => {
          if (isChallengeLost(failure)) onBack('sign-in-again');
        },
      },
    ),
  );

  function switchKind() {
    setKind((current) => (current === 'totp' ? 'recovery' : 'totp'));
    resetForm();
    resetMutation();
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-1 flex-col">
      <p className="text-body-lg text-grey-800">
        {kind === 'totp'
          ? 'Enter the 6-digit code from your authenticator app.'
          : 'Enter one of your recovery codes. Each code works once.'}
      </p>
      <div className="mt-6 flex flex-col gap-6">
        <UiInput
          key={kind}
          type="text"
          label={kind === 'totp' ? 'Authentication code' : 'Recovery code'}
          placeholder={kind === 'totp' ? '123456' : 'xxxxx-xxxxx'}
          autoComplete="one-time-code"
          inputMode={kind === 'totp' ? 'numeric' : 'text'}
          autoFocus
          error={errors.code?.message ?? codeError}
          {...register('code', {
            validate: (value) => validateCode(value, kind),
            onChange: () => resetMutation(),
          })}
        />
      </div>
      <UiButton
        type="button"
        variant="link"
        className="mt-6 self-start"
        onClick={switchKind}
      >
        {kind === 'totp' ? 'Use a recovery code' : 'Use an authenticator code'}
      </UiButton>
      <div className="mt-auto flex flex-col gap-3 pt-10">
        {otherError && (
          <p role="alert" className="text-body-sm text-red-400">
            {otherError}
          </p>
        )}
        <UiButton type="submit" className="w-full" disabled={isPending}>
          Verify
        </UiButton>
        <UiButton type="button" variant="link" onClick={() => onBack()}>
          Back
        </UiButton>
      </div>
    </form>
  );
}
