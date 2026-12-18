'use client';

import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  useRegenerateRecoveryCodesMutation,
  useTwoFactorDisableMutation,
} from '@/entities/user';
import { getThrottleMessage } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiDrawer } from '@/shared/ui/ui-drawer';
import { UiInput } from '@/shared/ui/ui-input';
import {
  GENERIC_ERROR_MESSAGE,
  INVALID_CODE_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
  isInvalidCode,
  isWrongPassword,
  normalizeCode,
  validateAnyCode,
  validatePassword,
  validateTotpCode,
} from '../model/validation';
import { RecoveryCodesPanel } from './recovery-codes-panel';

export type ConfirmMode = 'disable' | 'regenerate';

export interface ConfirmTwoFactorDrawerProps {
  open: boolean;
  mode: ConfirmMode;
  onClose: () => void;
  /** Called when the action is finished (and, for new codes, after they were saved). */
  onDone: () => void;
}

interface Values {
  password: string;
  code: string;
}

const COPY: Record<
  ConfirmMode,
  { title: string; intro: string; submit: string; codeLabel: string }
> = {
  disable: {
    title: 'Disable two-factor authentication',
    intro:
      'Confirm your password and a code from your authenticator app (or a recovery code). Your other devices will be signed out.',
    submit: 'Disable',
    codeLabel: 'Authentication or recovery code',
  },
  regenerate: {
    title: 'Regenerate recovery codes',
    intro:
      'Confirm your password and a code from your authenticator app. The old recovery codes stop working and your other devices will be signed out.',
    submit: 'Regenerate',
    codeLabel: 'Authentication code',
  },
};

/** Password + code re-check for "Disable" and "Regenerate recovery codes". Mount it only while open. */
export function ConfirmTwoFactorDrawer({
  open,
  mode,
  onClose,
  onDone,
}: ConfirmTwoFactorDrawerProps) {
  const formId = useId();
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const {
    register,
    handleSubmit,
    reset: resetForm,
    formState: { errors },
  } = useForm<Values>({ defaultValues: { password: '', code: '' } });

  const disable = useTwoFactorDisableMutation({ onSuccess: onDone });
  const regenerate = useRegenerateRecoveryCodesMutation({
    onSuccess: (data) => {
      setRecoveryCodes(data.recoveryCodes);
      resetForm();
    },
  });
  const mutation = mode === 'disable' ? disable : regenerate;
  const { title, intro, submit, codeLabel } = COPY[mode];

  const passwordError = isWrongPassword(mutation.error)
    ? WRONG_PASSWORD_MESSAGE
    : undefined;
  const codeError = isInvalidCode(mutation.error)
    ? INVALID_CODE_MESSAGE
    : undefined;
  const serverError =
    mutation.error && !passwordError && !codeError
      ? (getThrottleMessage(mutation.error) ?? GENERIC_ERROR_MESSAGE)
      : undefined;

  const onSubmit = handleSubmit(({ password, code }) => {
    const body = { password, code: normalizeCode(code) };
    if (mode === 'disable') disable.mutate(body);
    else regenerate.mutate(body);
  });

  return (
    <UiDrawer
      open={open}
      title={title}
      // Escape or a click outside must not throw new recovery codes away.
      onClose={recoveryCodes ? () => undefined : onClose}
      footer={
        recoveryCodes ? undefined : (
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
                disabled={mutation.isPending}
                aria-busy={mutation.isPending}
              >
                {submit}
              </UiButton>
            </div>
          </>
        )
      }
    >
      {recoveryCodes ? (
        <RecoveryCodesPanel codes={recoveryCodes} onDone={onDone} />
      ) : (
        <form id={formId} noValidate onSubmit={onSubmit}>
          <p className="text-body-lg text-grey-700">{intro}</p>
          <div className="mt-6 flex flex-col gap-6">
            <UiInput
              type="password"
              size="sm"
              label="Password"
              autoComplete="current-password"
              error={errors.password?.message ?? passwordError}
              {...register('password', {
                validate: validatePassword,
                onChange: () => mutation.reset(),
              })}
            />
            <UiInput
              type="text"
              size="sm"
              label={codeLabel}
              autoComplete="one-time-code"
              error={errors.code?.message ?? codeError}
              {...register('code', {
                validate:
                  mode === 'disable' ? validateAnyCode : validateTotpCode,
                onChange: () => mutation.reset(),
              })}
            />
          </div>
        </form>
      )}
    </UiDrawer>
  );
}
