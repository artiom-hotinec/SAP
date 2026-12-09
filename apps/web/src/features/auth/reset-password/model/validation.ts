export const MIN_PASSWORD_LENGTH = 8;

export interface ResetPasswordValues {
  password: string;
  confirmPassword: string;
}

export function validateNewPassword(password: string) {
  return password.length >= MIN_PASSWORD_LENGTH
    ? true
    : `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
}
