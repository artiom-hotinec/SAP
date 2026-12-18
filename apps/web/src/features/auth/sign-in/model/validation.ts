export interface SignInValues {
  email: string;
  password: string;
}

export type CodeKind = 'totp' | 'recovery';

export interface TwoFactorValues {
  code: string;
}

export function validatePassword(password: string) {
  return password ? true : 'Password is required';
}

/** The API ignores spaces and a dash in a recovery code, so the form does too. */
export function normalizeCode(code: string, kind: CodeKind) {
  const compact = code.replace(/[\s-]/g, '');

  return kind === 'totp'
    ? compact
    : `${compact.slice(0, 5)}-${compact.slice(5)}`;
}

export function validateCode(code: string, kind: CodeKind) {
  const compact = code.replace(/[\s-]/g, '');
  if (!compact) {
    return kind === 'totp' ? 'Enter the 6-digit code' : 'Enter a recovery code';
  }
  if (kind === 'totp') {
    return /^\d{6}$/.test(compact) ? true : 'The code has 6 digits';
  }

  return /^[a-z0-9]{10}$/i.test(compact)
    ? true
    : 'A recovery code looks like xxxxx-xxxxx';
}
