export interface SignInValues {
  email: string;
  password: string;
}

export function validatePassword(password: string) {
  return password ? true : 'Password is required';
}
