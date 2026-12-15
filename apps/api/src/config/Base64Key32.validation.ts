import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'base64Key32' })
export class Base64Key32 implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const bytes = Buffer.from(value, 'base64');
    // length 32, and the round trip rejects strings that aren't real base64
    return bytes.length === 32 && bytes.toString('base64') === value;
  }

  defaultMessage(args?: ValidationArguments): string {
    return `${args?.property} must be base64 for exactly 32 bytes (openssl rand -base64 32)`;
  }
}
