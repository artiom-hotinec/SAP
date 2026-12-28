import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { UserRole } from '../generated/prisma/enums.js';

export class SignUpBodyDto {
  @ApiProperty({
    example: 'test@gmail.com',
  })
  @IsEmail()
  email: string;

  @ApiProperty({
    example: '1234',
  })
  @IsNotEmpty()
  password: string;
}

export class SignUpResponseDto {
  @ApiProperty({ example: 'test@gmail.com' })
  email: string;
}

export class SignInBodyDto {
  @ApiProperty({
    example: 'test@gmail.com',
  })
  @IsEmail()
  email: string;

  @ApiProperty({
    example: '1234',
  })
  @IsNotEmpty()
  password: string;
}

export class GetSessionInfoDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  email: string;

  @ApiProperty({ enum: UserRole })
  role: UserRole;

  @ApiProperty()
  iat: number;

  @ApiProperty()
  exp: number;

  @ApiProperty()
  sid: string;
}

export class ConfirmEmailBodyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  token: string;
}

export class ResendConfirmationBodyDto {
  @ApiProperty()
  @IsEmail()
  @IsNotEmpty()
  email: string;
}

export class ForgotPasswordBodyDto {
  @ApiProperty({ example: 'test@gmail.com' })
  @IsEmail()
  email: string;
}

export class ResetPasswordBodyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  token: string;

  @ApiProperty({ minLength: 8, example: 'N3w-passw0rd' })
  @IsString()
  password: string;
}

export class SignInResponseDto {
  @ApiProperty({
    description:
      'true = password accepted, the 2FA code is still needed (only the mfa-challenge cookie is set)',
  })
  twoFactorRequired: boolean;
}

export class TwoFactorLoginBodyDto {
  @ApiProperty({
    description: 'A 6-digit authenticator code or a recovery code',
    example: '123456',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code: string;
}
