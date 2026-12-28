import 'reflect-metadata';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  Validate,
  validateSync,
} from 'class-validator';
import { plainToInstance, Transform, Type } from 'class-transformer';
import { Base64Key32 } from './Base64Key32.validation.js';

export const LOG_LEVELS = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
export type LogLevelName = (typeof LOG_LEVELS)[number];

// Number() turns '' into 0, which would silently pass `@Min(0)`; treat a blank value as invalid.
const toNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? NaN : Number(value);

export class Env {
  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsString()
  @IsNotEmpty()
  JWT_SECRET!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3003;

  @IsString()
  @IsNotEmpty()
  UPLOADS_DIR: string = 'uploads';

  @IsIn(LOG_LEVELS)
  LOG_LEVEL: LogLevelName = 'log';

  @IsString()
  @IsNotEmpty()
  MAIL_HOST: string = 'localhost';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  MAIL_PORT: number = 1025;

  @IsString()
  @IsOptional()
  MAIL_USER: string | undefined;

  @IsString()
  @IsOptional()
  MAIL_PASSWORD: string | undefined;

  @IsString()
  @IsNotEmpty()
  MAIL_FROM: string = 'SAP <no-reply@sap.local>';

  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  MAIL_SECURE: boolean = false;

  @IsString()
  @IsNotEmpty()
  @IsUrl({
    require_tld: false,
  })
  WEB_URL: string = 'http://localhost:3000';

  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  THROTTLE_ENABLED: boolean = true;

  @Transform(toNumber)
  @IsNumber()
  @IsPositive()
  THROTTLE_LIMIT_MULTIPLIER: number = 1;

  @Transform(toNumber)
  @IsInt()
  @Min(0)
  TRUST_PROXY_HOPS: number = 0;

  @Transform(toNumber)
  @IsInt()
  @Min(1)
  ACCESS_TOKEN_TTL_MINUTES: number = 15;

  @Transform(toNumber)
  @IsInt()
  @Min(1)
  REFRESH_TOKEN_TTL_DAYS: number = 7;

  @Transform(toNumber)
  @IsInt()
  @Min(1)
  REFRESH_FAMILY_MAX_DAYS: number = 30;

  @IsString()
  @IsNotEmpty()
  @Validate(Base64Key32)
  TOTP_ENCRYPTION_KEY!: string;

  @IsString()
  @IsNotEmpty()
  TOTP_ISSUER: string = 'SAP';

  // A blank value (`REDIS_URL=` in a .env file or a test config) means "off".
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsOptional()
  @IsString()
  @Matches(/^rediss?:\/\/\S+$/, {
    message: 'REDIS_URL must start with redis:// or rediss://',
  })
  REDIS_URL: string | undefined;

  @IsString()
  @IsNotEmpty()
  REDIS_KEY_PREFIX: string = 'sap:';

  @Transform(toNumber)
  @IsInt()
  @Min(0)
  STATS_CACHE_TTL_SECONDS: number = 60;
}

export function validateEnv(config: Record<string, string | undefined>): Env {
  const env = plainToInstance(Env, config, { exposeDefaultValues: true });

  const errors = validateSync(env);

  const lines = errors.map(
    (e) =>
      `  - ${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`,
  );

  // Cross-field rule, checked only when both values are valid on their own.
  // A cap shorter than one refresh token would make every refresh fail.
  const invalid = new Set(errors.map((e) => e.property));
  if (
    !invalid.has('REFRESH_TOKEN_TTL_DAYS') &&
    !invalid.has('REFRESH_FAMILY_MAX_DAYS') &&
    env.REFRESH_FAMILY_MAX_DAYS < env.REFRESH_TOKEN_TTL_DAYS
  ) {
    lines.push(
      '  - REFRESH_FAMILY_MAX_DAYS: must be >= REFRESH_TOKEN_TTL_DAYS',
    );
  }

  if (lines.length > 0) {
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }

  return env;
}
