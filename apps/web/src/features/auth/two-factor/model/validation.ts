export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.';
export const WRONG_PASSWORD_MESSAGE = 'Password is incorrect';
export const INVALID_CODE_MESSAGE = 'Invalid code';

export function validatePassword(password: string) {
  return password ? true : 'Password is required';
}

/** An authenticator code: exactly 6 digits (spaces are ignored). */
export function validateTotpCode(code: string) {
  return /^\d{6}$/.test(code.replace(/\s/g, ''))
    ? true
    : 'Enter the 6-digit code';
}

/** An authenticator code, or (where the API accepts it) a recovery code. */
export function validateAnyCode(code: string) {
  const compact = code.replace(/[\s-]/g, '');

  return /^\d{6}$/.test(compact) || /^[a-z0-9]{10}$/i.test(compact)
    ? true
    : 'Enter the 6-digit code or a recovery code';
}

export function normalizeCode(code: string) {
  return code.replace(/\s/g, '');
}

function readType(error: unknown) {
  return (error as { response?: { data?: { type?: unknown } } } | null)
    ?.response?.data?.type;
}

function readStatus(error: unknown) {
  return (error as { response?: { status?: number } } | null)?.response?.status;
}

/** Plain 401 from the password re-check; 401 with a type is a code problem. */
export function isWrongPassword(error: unknown) {
  return readStatus(error) === 401 && readType(error) === undefined;
}

/** 401 `invalid-2fa-code` (disable, recovery codes) or 400 `invalid-code` (enable). */
export function isInvalidCode(error: unknown) {
  const type = readType(error);

  return type === 'invalid-2fa-code' || type === 'invalid-code';
}

/** `secret` as groups of 4 so it can be typed into an authenticator by hand. */
export function formatSecret(secret: string) {
  return secret
    .replace(/\s/g, '')
    .replace(/(.{4})/g, '$1 ')
    .trim();
}
