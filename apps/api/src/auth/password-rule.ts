import { BadRequestException } from '@nestjs/common';

export const MIN_PASSWORD_LENGTH = 8;

export function assertValidPassword(password: unknown) {
  if (typeof password !== 'string') {
    throw new BadRequestException({ type: 'password-not-a-string' });
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new BadRequestException({ type: 'password-too-short' });
  }
}
