'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  sessionQueryKey,
  useCompleteTwoFactorLoginMutation,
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

export const INVALID_2FA_CODE_MESSAGE = 'Invalid code';
export const SIGN_IN_AGAIN_MESSAGE = 'Please sign in again';

/** 401 `{ type: 'invalid-2fa-code' }`: the challenge is fine, the code is wrong. */
export function isInvalidTwoFactorCode(error: ErrorType<unknown> | null) {
  const data = error?.response?.data as { type?: unknown } | undefined;

  return error?.response?.status === 401 && data?.type === 'invalid-2fa-code';
}

/** Any other 401 on the code step: the challenge is missing, expired or burnt. */
export function isChallengeLost(error: ErrorType<unknown> | null) {
  return error?.response?.status === 401 && !isInvalidTwoFactorCode(error);
}

function useFinishSignIn() {
  const router = useRouter();
  const queryClient = useQueryClient();

  return async () => {
    await queryClient.invalidateQueries({ queryKey: sessionQueryKey });
    router.replace(ROUTES.dashboard);
  };
}

export function useSignIn({
  onTwoFactorRequired,
}: {
  /** The password was right but the account needs a code; no session exists yet. */
  onTwoFactorRequired: () => void;
}) {
  const finish = useFinishSignIn();

  return useSignInMutation({
    onSuccess: async (data) => {
      if (data.twoFactorRequired) {
        onTwoFactorRequired();
        return;
      }
      await finish();
    },
  });
}

export function useTwoFactorSignIn() {
  const finish = useFinishSignIn();

  return useCompleteTwoFactorLoginMutation({ onSuccess: finish });
}
