'use client';

import { useForm } from 'react-hook-form';
import { useForgotPasswordMutation } from '@/entities/session';
import { ROUTES } from '@/shared/config';
import { getThrottleMessage, validateEmail } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiInput } from '@/shared/ui/ui-input';
import { UiLink } from '@/shared/ui/ui-link';
import { ERROR_MESSAGE, SENT_MESSAGE } from '../model/messages';

interface ForgotPasswordValues {
  email: string;
}

/** Asks for a reset link. The API gives the same answer for every address, so the page does too. */
export function ForgotPasswordForm() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordValues>({ defaultValues: { email: '' } });
  const { mutate, isPending, isSuccess, isError, error, reset } =
    useForgotPasswordMutation();

  const onSubmit = handleSubmit((values) => mutate(values));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h2 leading-9.5 text-grey-800">Forgot password?</h1>
      {isSuccess ? (
        <p role="status" className="text-body-lg text-grey-800">
          {SENT_MESSAGE}
        </p>
      ) : (
        <>
          <p className="text-body-lg text-grey-800">
            Enter your email and we will send you a link to set a new password.
          </p>
          <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
            <UiInput
              type="email"
              label="Email"
              placeholder="Your email"
              autoComplete="email"
              error={errors.email?.message}
              {...register('email', {
                setValueAs: (value: string) => value.trim(),
                validate: validateEmail,
                onChange: () => reset(),
              })}
            />
            {isError && (
              <p role="alert" className="text-body-sm text-red-400">
                {getThrottleMessage(error) ?? ERROR_MESSAGE}
              </p>
            )}
            <UiButton type="submit" className="w-full" disabled={isPending}>
              Send reset link
            </UiButton>
          </form>
        </>
      )}
      <UiLink href={ROUTES.signIn}>Back to sign in</UiLink>
    </div>
  );
}
