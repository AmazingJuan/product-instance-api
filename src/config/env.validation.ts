import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export class EnvironmentVariables {
  @IsOptional()
  @IsIn(['development', 'production', 'test'])
  NODE_ENV: 'development' | 'production' | 'test' = 'development';

  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : 3000))
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL: string;

  @IsOptional()
  @IsString()
  DATABASE_URL_UNPOOLED?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  DB_SSL = false;

  @IsString()
  @MinLength(32, { message: 'JWT_SECRET must be at least 32 characters long' })
  JWT_SECRET: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  JWT_EXPIRES_IN = '1h';

  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : 3))
  @IsInt()
  @Min(1)
  DEFAULT_INSTANCE_LIMIT = 3;

  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : 60000))
  @IsInt()
  @Min(1000)
  THROTTLE_TTL_MS = 60000;

  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : 60))
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT = 60;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  TRUST_PROXY = false;

  @IsOptional()
  @IsString()
  CORS_ORIGINS = '';

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? true : value === true || value === 'true'))
  @IsBoolean()
  SWAGGER_ENABLED = true;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim().toLowerCase() : undefined,
  )
  @IsEmail()
  ADMIN_EMAIL?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value !== '' ? value : undefined))
  @IsString()
  @MinLength(8, { message: 'ADMIN_PASSWORD must be at least 8 characters long' })
  ADMIN_PASSWORD?: string;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
  });

  const errors = validateSync(validated, {
    skipMissingProperties: false,
    whitelist: false,
  });

  if (errors.length > 0) {
    const details = errors
      .map((err) => Object.values(err.constraints ?? {}).join(', '))
      .filter(Boolean)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  if (Boolean(validated.ADMIN_EMAIL) !== Boolean(validated.ADMIN_PASSWORD)) {
    throw new Error(
      'Invalid environment configuration: ADMIN_EMAIL and ADMIN_PASSWORD must both be set together',
    );
  }

  return validated;
}
