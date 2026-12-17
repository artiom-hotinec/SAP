import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class SetupBodyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  password: string;
}

export class EnableBodyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  code: string;
}

export class DisableBodyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  password: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  code: string;
}

export class RegenerateBodyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  password: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  code: string;
}

export class SetupResponseDto {
  @ApiProperty()
  otpauthUri: string;

  @ApiProperty()
  secret: string;

  @ApiProperty()
  qrDataUrl: string;
}

export class RecoveryCodesResponseDto {
  @ApiProperty({ type: String, isArray: true, example: ['k3j9x-a8d2m'] })
  recoveryCodes: string[];
}
