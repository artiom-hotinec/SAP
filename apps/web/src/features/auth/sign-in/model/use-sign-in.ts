'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  sessionQueryKey,
  useResendConfirmationMutation,
  useSignInMutation,
} from '@/entities/session';
import type { ErrorType } from '@/shared/api';
import { ROUTES } from '@/shared/config';

export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.';

export const EMAIL_NOT_VERIFIED_MESSAGE =
  'Please confirm your email address first. We sent you a link when you registered.';
export const RESEND_SENT_MESSAGE =
  'If this email is waiting for confirmation, a new link is on its way. It can take a minute.';

export function isInvalidCredentials(error: ErrorType<unknown> | null) {
  return error?.response?.status === 401;
}

/** The API answers 403 `{ type: 'email-not-verified' }` for a correct password with an unconfirmed email. */
export function isEmailNotVerified(error: ErrorType<unknown> | null) {
  const data = error?.response?.data as { type?: unknown } | undefined;

  return error?.response?.status === 403 && data?.type === 'email-not-verified';
}

/** Asks the API to mail a new confirmation link; it never says whether one was sent. */
export function useResendConfirmation() {
  return useResendConfirmationMutation();
}

export function useSignIn() {
  const router = useRouter();
  const queryClient = useQueryClient();

  return useSignInMutation({
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: sessionQueryKey });
      router.replace(ROUTES.dashboard);
    },
  });
}
