'use client';

import { useForm } from 'react-hook-form';
import { useResendConfirmationMutation } from '@/entities/session';
import { validateEmail } from '@/shared/lib';
import { UiButton } from '@/shared/ui/ui-button';
import { UiInput } from '@/shared/ui/ui-input';

interface ResendValues {
  email: string;
}

const SENT_MESSAGE =
  'If this email is waiting for confirmation, a new link is on its way. It can take a minute.';
const ERROR_MESSAGE = 'Something went wrong. Please try again.';

/** Asks for a new confirmation link. The API gives the same answer for every address. */
export function ResendConfirmationForm() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResendValues>({ defaultValues: { email: '' } });
  const { mutate, isPending, isSuccess, isError, reset } =
    useResendConfirmationMutation();

  const onSubmit = handleSubmit((values) => mutate(values));

  if (isSuccess) {
    return <p className="text-body-lg text-grey-800">{SENT_MESSAGE}</p>;
  }

  return (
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
          {ERROR_MESSAGE}
        </p>
      )}
      <UiButton type="submit" className="w-full" disabled={isPending}>
        Send a new link
      </UiButton>
    </form>
  );
}
