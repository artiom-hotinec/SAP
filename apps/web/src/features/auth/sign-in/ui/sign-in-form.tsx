'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { ROUTES } from '@/shared/config';
import { getThrottleMessage, validateEmail } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiInput } from '@/shared/ui/ui-input';
import { UiLink } from '@/shared/ui/ui-link';
import {
  EMAIL_NOT_VERIFIED_MESSAGE,
  GENERIC_ERROR_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  RESEND_SENT_MESSAGE,
  SIGN_IN_AGAIN_MESSAGE,
  isEmailNotVerified,
  isInvalidCredentials,
  useResendConfirmation,
  useSignIn,
} from '../model/use-sign-in';
import { validatePassword } from '../model/validation';
import type { SignInValues } from '../model/validation';
import { TwoFactorStep } from './two-factor-step';

export interface SignInFormProps {
  /** Content rendered between the "Forgot Password" link and the submit button. */
  children?: ReactNode;
}

export function SignInForm({ children }: SignInFormProps) {
  const {
    register,
    handleSubmit,
    getValues,
    resetField,
    reset: resetForm,
    formState: { errors },
  } = useForm<SignInValues>({ defaultValues: { email: '', password: '' } });
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [signInAgain, setSignInAgain] = useState(false);
  const {
    mutate,
    isPending,
    error,
    reset: resetMutation,
  } = useSignIn({
    onTwoFactorRequired: () => {
      setSignInAgain(false);
      setStep('code');
    },
  });
  const resend = useResendConfirmation();
  const resetResend = resend.reset;

  // With `cacheComponents` Next keeps this page alive (hidden) after navigating
  // away, so clear the fields and server error when it is hidden or unmounted.
  // Otherwise the previous credentials reappear after signing out.
  useEffect(
    () => () => {
      resetForm();
      resetMutation();
      resetResend();
      setStep('password');
      setSignInAgain(false);
    },
    [resetForm, resetMutation, resetResend],
  );

  const credentialsError = isInvalidCredentials(error)
    ? INVALID_CREDENTIALS_MESSAGE
    : undefined;
  const notVerified = isEmailNotVerified(error);
  const throttleMessage = getThrottleMessage(error);
  const genericError =
    error && !credentialsError && !notVerified
      ? (throttleMessage ?? GENERIC_ERROR_MESSAGE)
      : undefined;

  const onSubmit = handleSubmit((values) => mutate(values));

  if (step === 'code') {
    return (
      <TwoFactorStep
        onBack={(notice) => {
          // The password is not kept once the code step is left.
          resetField('password');
          resetMutation();
          setSignInAgain(notice === 'sign-in-again');
          setStep('password');
        }}
      />
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-1 flex-col">
      <div className="flex flex-col gap-6">
        <UiInput
          type="email"
          label="Email"
          placeholder="Your email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email', {
            setValueAs: (value: string) => value.trim(),
            validate: validateEmail,
            onChange: () => {
              resetMutation();
              resetResend();
              setSignInAgain(false);
            },
          })}
        />
        <UiInput
          type="password"
          label="Password"
          placeholder="Your password"
          autoComplete="current-password"
          error={errors.password?.message ?? credentialsError}
          {...register('password', {
            validate: validatePassword,
            onChange: () => {
              resetMutation();
              setSignInAgain(false);
            },
          })}
        />
      </div>
      <UiLink href={ROUTES.forgotPassword} className="mt-6 self-end">
        Forgot password?
      </UiLink>
      <div className="mt-10">{children}</div>
      <div className="mt-auto flex flex-col gap-3">
        {notVerified && (
          <div role="alert" className="flex flex-col gap-2">
            <p className="text-body-sm text-red-400">
              {EMAIL_NOT_VERIFIED_MESSAGE}
            </p>
            {resend.isSuccess ? (
              <p className="text-body-sm text-grey-800">
                {RESEND_SENT_MESSAGE}
              </p>
            ) : (
              <UiButton
                variant="link"
                className="self-start"
                disabled={resend.isPending}
                onClick={() => resend.mutate({ email: getValues('email') })}
              >
                Resend confirmation email
              </UiButton>
            )}
            {resend.isError && (
              <p className="text-body-sm text-red-400">
                {GENERIC_ERROR_MESSAGE}
              </p>
            )}
          </div>
        )}
        {signInAgain && (
          <p role="alert" className="text-body-sm text-red-400">
            {SIGN_IN_AGAIN_MESSAGE}
          </p>
        )}
        {genericError && (
          <p role="alert" className="text-body-sm text-red-400">
            {genericError}
          </p>
        )}
        <UiButton type="submit" className="w-full" disabled={isPending}>
          Sign In
        </UiButton>
      </div>
    </form>
  );
}
