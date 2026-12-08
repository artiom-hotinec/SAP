import { useMutation } from '@tanstack/react-query';
import type { UseMutationOptions } from '@tanstack/react-query';
import {
  authControllerConfirmEmail,
  authControllerResendConfirmationEmail,
  authControllerSignIn,
  authControllerSignOut,
} from '@/shared/api';
import type {
  ConfirmEmailBodyDto,
  ErrorType,
  ResendConfirmationBodyDto,
  SignInBodyDto,
} from '@/shared/api';

type MutationOptions<TVariables> = Omit<
  UseMutationOptions<void, ErrorType<unknown>, TVariables>,
  'mutationFn'
>;

export function useSignInMutation(options?: MutationOptions<SignInBodyDto>) {
  return useMutation({
    ...options,
    mutationFn: (body: SignInBodyDto) => authControllerSignIn(body),
  });
}

export function useSignOutMutation(options?: MutationOptions<void>) {
  return useMutation({
    ...options,
    mutationFn: () => authControllerSignOut(),
  });
}

/** `POST /auth/confirm-email`: 400 `{ type: 'invalid-token' }` for an unknown, used or expired token. */
export function useConfirmEmailMutation(
  options?: MutationOptions<ConfirmEmailBodyDto>,
) {
  return useMutation({
    ...options,
    mutationFn: (body: ConfirmEmailBodyDto) => authControllerConfirmEmail(body),
  });
}

/** `POST /auth/resend-confirmation`: always 200, whether or not a mail was sent. */
export function useResendConfirmationMutation(
  options?: MutationOptions<ResendConfirmationBodyDto>,
) {
  return useMutation({
    ...options,
    mutationFn: (body: ResendConfirmationBodyDto) =>
      authControllerResendConfirmationEmail(body),
  });
}
