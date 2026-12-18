import { useMutation } from '@tanstack/react-query';
import type { UseMutationOptions } from '@tanstack/react-query';
import {
  authControllerCompleteTwoFactorLogin,
  authControllerConfirmEmail,
  authControllerRequestPasswordReset,
  authControllerResetPassword,
  authControllerResendConfirmationEmail,
  authControllerSignIn,
  authControllerSignOut,
  authControllerSignOutAll,
} from '@/shared/api';
import type {
  ConfirmEmailBodyDto,
  ErrorType,
  ForgotPasswordBodyDto,
  ResendConfirmationBodyDto,
  ResetPasswordBodyDto,
  SignInBodyDto,
  SignInResponseDto,
  TwoFactorLoginBodyDto,
} from '@/shared/api';

type MutationOptions<TVariables, TData = void> = Omit<
  UseMutationOptions<TData, ErrorType<unknown>, TVariables>,
  'mutationFn'
>;

/** `POST /auth/login`: `twoFactorRequired: true` means no session yet, the code step follows. */
export function useSignInMutation(
  options?: MutationOptions<SignInBodyDto, SignInResponseDto>,
) {
  return useMutation({
    ...options,
    mutationFn: (body: SignInBodyDto) => authControllerSignIn(body),
  });
}

/**
 * `POST /auth/2fa/login`: 401 `{ type: 'invalid-2fa-code' }` for a wrong code,
 * a plain 401 for a missing, expired or burnt challenge.
 */
export function useCompleteTwoFactorLoginMutation(
  options?: MutationOptions<TwoFactorLoginBodyDto, SignInResponseDto>,
) {
  return useMutation({
    ...options,
    mutationFn: (body: TwoFactorLoginBodyDto) =>
      authControllerCompleteTwoFactorLogin(body),
  });
}

export function useSignOutMutation(options?: MutationOptions<void>) {
  return useMutation({
    ...options,
    mutationFn: () => authControllerSignOut(),
  });
}

/** `POST /auth/logout-all`: revokes every session of the user and clears both cookies. */
export function useSignOutAllMutation(options?: MutationOptions<void>) {
  return useMutation({
    ...options,
    mutationFn: () => authControllerSignOutAll(),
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

/** `POST /auth/forgot-password`: always 200, whether or not a mail was sent. */
export function useForgotPasswordMutation(
  options?: MutationOptions<ForgotPasswordBodyDto>,
) {
  return useMutation({
    ...options,
    mutationFn: (body: ForgotPasswordBodyDto) =>
      authControllerRequestPasswordReset(body),
  });
}

/** `POST /auth/reset-password`: 400 `{ type: 'invalid-token' }` for an unknown, used or expired token. */
export function useResetPasswordMutation(
  options?: MutationOptions<ResetPasswordBodyDto>,
) {
  return useMutation({
    ...options,
    mutationFn: (body: ResetPasswordBodyDto) =>
      authControllerResetPassword(body),
  });
}
