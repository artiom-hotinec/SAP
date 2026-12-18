import { useMutation } from '@tanstack/react-query';
import type { UseMutationOptions } from '@tanstack/react-query';
import {
  twoFactorControllerDisable,
  twoFactorControllerEnable,
  twoFactorControllerRecoveryCodes,
  twoFactorControllerSetup,
} from '@/shared/api';
import type {
  DisableBodyDto,
  EnableBodyDto,
  ErrorType,
  RecoveryCodesResponseDto,
  RegenerateBodyDto,
  SetupBodyDto,
  SetupResponseDto,
} from '@/shared/api';

/**
 * The responses of the setup and recovery-code routes hold the secret and the
 * recovery codes. `gcTime: 0` drops the mutation result as soon as no component
 * observes it; the feature copies what it needs into its own state.
 */
type MutationOptions<TVariables, TData = void> = Omit<
  UseMutationOptions<TData, ErrorType<unknown>, TVariables>,
  'mutationFn' | 'gcTime'
>;

/** `POST /auth/2fa/setup`: password re-check, then a fresh unconfirmed secret. 401 = wrong password, 409 = already on. */
export function useTwoFactorSetupMutation(
  options?: MutationOptions<SetupBodyDto, SetupResponseDto>,
) {
  return useMutation({
    ...options,
    gcTime: 0,
    mutationFn: (body: SetupBodyDto) => twoFactorControllerSetup(body),
  });
}

/** `POST /auth/2fa/enable`: 400 `{ type: 'invalid-code' }` for a wrong first code. Returns the recovery codes once. */
export function useTwoFactorEnableMutation(
  options?: MutationOptions<EnableBodyDto, RecoveryCodesResponseDto>,
) {
  return useMutation({
    ...options,
    gcTime: 0,
    mutationFn: (body: EnableBodyDto) => twoFactorControllerEnable(body),
  });
}

/** `POST /auth/2fa/disable`: plain 401 = wrong password, 401 `{ type: 'invalid-2fa-code' }` = wrong code. */
export function useTwoFactorDisableMutation(
  options?: MutationOptions<DisableBodyDto>,
) {
  return useMutation({
    ...options,
    gcTime: 0,
    mutationFn: (body: DisableBodyDto) => twoFactorControllerDisable(body),
  });
}

/** `POST /auth/2fa/recovery-codes`: same errors as disable; the code must be a TOTP code. Returns new codes once. */
export function useRegenerateRecoveryCodesMutation(
  options?: MutationOptions<RegenerateBodyDto, RecoveryCodesResponseDto>,
) {
  return useMutation({
    ...options,
    gcTime: 0,
    mutationFn: (body: RegenerateBodyDto) =>
      twoFactorControllerRecoveryCodes(body),
  });
}
