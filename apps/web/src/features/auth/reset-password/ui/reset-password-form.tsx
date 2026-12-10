'use client';

import { useForm } from 'react-hook-form';
import { useResetPasswordMutation } from '@/entities/session';
import { ROUTES } from '@/shared/config';
import { getThrottleMessage } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiInput } from '@/shared/ui/ui-input';
import { UiLink } from '@/shared/ui/ui-link';
import { useLinkToken } from '../model/use-link-token';
import { validateNewPassword } from '../model/validation';
import type { ResetPasswordValues } from '../model/validation';

export interface ResetPasswordFormProps {
  /** The `token` query parameter of the link in the mail. */
  token?: string;
}

const ERROR_MESSAGE = 'Something went wrong. Please try again.';

export function ResetPasswordForm({ token }: ResetPasswordFormProps) {
  const linkToken = useLinkToken(token);
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<ResetPasswordValues>({
    defaultValues: { password: '', confirmPassword: '' },
  });
  const { mutate, isPending, isSuccess, error, reset } =
    useResetPasswordMutation();

  // The API answers 400 for an unknown, expired or already used token.
  const invalidLink = error?.response?.status === 400;
  const serverError = error && !invalidLink;

  if (!linkToken || invalidLink) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-h2 leading-9.5 text-grey-800">
          This link is not valid
        </h1>
        <p className="text-body-lg text-grey-800">
          The reset link is invalid, expired or already used. Request a new one
          to set your password.
        </p>
        <UiLink href={ROUTES.forgotPassword} size="lg">
          Request a new link
        </UiLink>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div role="status" className="flex flex-col gap-6">
        <h1 className="text-h2 leading-9.5 text-grey-800">Password changed</h1>
        <p className="text-body-lg text-grey-800">
          Your password is updated. You can sign in with it now.
        </p>
        <UiLink href={ROUTES.signIn} size="lg">
          Go to sign in
        </UiLink>
      </div>
    );
  }

  const onSubmit = handleSubmit(({ password }) =>
    mutate({ token: linkToken, password }),
  );

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-h2 leading-9.5 text-grey-800">Set a new password</h1>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <UiInput
          type="password"
          label="New password"
          placeholder="At least 8 characters"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password', {
            validate: validateNewPassword,
            onChange: () => reset(),
          })}
        />
        <UiInput
          type="password"
          label="Confirm password"
          placeholder="Repeat the password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword', {
            validate: (value) =>
              value === getValues('password') || 'Passwords do not match',
            onChange: () => reset(),
          })}
        />
        {serverError && (
          <p role="alert" className="text-body-sm text-red-400">
            {getThrottleMessage(error) ?? ERROR_MESSAGE}
          </p>
        )}
        <UiButton type="submit" className="w-full" disabled={isPending}>
          Set password
        </UiButton>
      </form>
      <UiLink href={ROUTES.signIn}>Back to sign in</UiLink>
    </div>
  );
}
