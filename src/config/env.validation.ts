import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

/** Placeholder values shipped in `.env.example`; refused when NODE_ENV=production. */
export const PLACEHOLDER_JWT_SECRET = 'change-me-to-a-long-random-secret-at-least-32-chars';
export const PLACEHOLDER_ADMIN_PASSWORD = 'AdminChangeMe123!';

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on']);
const FALSE_VALUES = new Set(['false', '0', 'no', 'off']);

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

/** Treats unset/blank values as "use the default"; leaves junk untouched so validation rejects it. */
function toInt(defaultValue: number) {
  return ({ value }: { value: unknown }): unknown => {
    if (isBlank(value)) {
      return defaultValue;
    }
    if (typeof value === 'number') {
      return value;
    }
    return typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  };
}

/** Strict boolean parsing: unknown strings (e.g. "ture") fail validation instead of silently becoming false. */
function toBool(defaultValue: boolean) {
  return ({ value }: { value: unknown }): unknown => {
    if (isBlank(value)) {
      return defaultValue;
    }
    if (typeof value === 'boolean') {
      return value;
    }
    const normalized = String(value).trim().toLowerCase();
    if (TRUE_VALUES.has(normalized)) return true;
    if (FALSE_VALUES.has(normalized)) return false;
    return value;
  };
}

function toOptionalString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export class EnvironmentVariables {
  @IsOptional()
  @IsIn(['development', 'production', 'test'])
  NODE_ENV: 'development' | 'production' | 'test' = 'development';

  @Transform(toInt(3000))
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @Transform(toOptionalString)
  @IsString()
  @IsNotEmpty()
  @Matches(/^postgres(ql)?:\/\//, { message: 'DATABASE_URL must be a postgres:// or postgresql:// URL' })
  DATABASE_URL: string;

  @Transform(toOptionalString)
  @IsOptional()
  @Matches(/^postgres(ql)?:\/\//, {
    message: 'DATABASE_URL_UNPOOLED must be a postgres:// or postgresql:// URL',
  })
  DATABASE_URL_UNPOOLED?: string;

  @Transform(toBool(false))
  @IsBoolean()
  DB_SSL = false;

  /** Optional PEM-encoded CA bundle for providers using a private/self-signed CA. */
  @Transform(toOptionalString)
  @IsOptional()
  @IsString()
  DB_SSL_CA?: string;

  @IsString()
  @MinLength(32, { message: 'JWT_SECRET must be at least 32 characters long' })
  JWT_SECRET: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : '1h',
  )
  @Matches(/^\d+(ms|s|m|h|d|w|y)?$/, {
    message: 'JWT_EXPIRES_IN must be a number of seconds or a duration such as 15m, 1h, 7d',
  })
  JWT_EXPIRES_IN = '1h';

  @Transform(toInt(3))
  @IsInt()
  @Min(1)
  DEFAULT_INSTANCE_LIMIT = 3;

  /**
   * Seconds a slot stays occupied after a customer deactivates their own instance.
   * Prevents rapid deactivate/re-register cycling to share one licence across more servers.
   * Admin deactivations always free the slot immediately. 0 disables the cooldown.
   */
  @Transform(toInt(0))
  @IsInt()
  @Min(0)
  @Max(30 * 24 * 60 * 60)
  SELF_DEACTIVATION_COOLDOWN_SECONDS = 0;

  @Transform(toInt(60000))
  @IsInt()
  @Min(1000)
  THROTTLE_TTL_MS = 60000;

  @Transform(toInt(60))
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT = 60;

  @Transform(toBool(false))
  @IsBoolean()
  TRUST_PROXY = false;

  @IsOptional()
  @IsString()
  CORS_ORIGINS = '';

  /** Defaults to enabled outside production, disabled in production unless explicitly turned on. */
  @Transform(toBool(true))
  @IsBoolean()
  SWAGGER_ENABLED = true;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim().toLowerCase() : undefined,
  )
  @IsEmail()
  ADMIN_EMAIL?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value !== '' ? value : undefined,
  )
  @IsString()
  @MinLength(12, { message: 'ADMIN_PASSWORD must be at least 12 characters long' })
  ADMIN_PASSWORD?: string;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
    exposeDefaultValues: true,
  });

  // Transforms only run for keys that are present, so environment-dependent defaults are resolved here.
  if (isBlank(config.SWAGGER_ENABLED)) {
    validated.SWAGGER_ENABLED = validated.NODE_ENV !== 'production';
  }

  const errors = validateSync(validated, {
    skipMissingProperties: false,
    whitelist: false,
  });

  const problems = errors.map((err) => Object.values(err.constraints ?? {}).join(', ')).filter(Boolean);

  if (Boolean(validated.ADMIN_EMAIL) !== Boolean(validated.ADMIN_PASSWORD)) {
    problems.push('ADMIN_EMAIL and ADMIN_PASSWORD must both be set together');
  }

  if (validated.ADMIN_PASSWORD && Buffer.byteLength(validated.ADMIN_PASSWORD, 'utf8') > 72) {
    problems.push('ADMIN_PASSWORD must be at most 72 bytes (bcrypt limit)');
  }

  if (validated.NODE_ENV === 'production') {
    if (validated.JWT_SECRET === PLACEHOLDER_JWT_SECRET) {
      problems.push('JWT_SECRET is still the example placeholder; generate one with `openssl rand -base64 48`');
    }
    if (validated.ADMIN_PASSWORD === PLACEHOLDER_ADMIN_PASSWORD) {
      problems.push('ADMIN_PASSWORD is still the example placeholder');
    }
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment configuration: ${problems.join('; ')}`);
  }

  return validated;
}
