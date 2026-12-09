import { PLACEHOLDER_JWT_SECRET, validateEnv } from './env.validation';

describe('validateEnv', () => {
  const validBase = {
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/test',
    JWT_SECRET: 'a-very-long-secret-key-that-is-at-least-32-chars',
  };

  it('accepts valid configuration and applies defaults', () => {
    const result = validateEnv(validBase);

    expect(result.NODE_ENV).toBe('development');
    expect(result.PORT).toBe(3000);
    expect(result.DB_SSL).toBe(false);
    expect(result.DEFAULT_INSTANCE_LIMIT).toBe(3);
    expect(result.JWT_EXPIRES_IN).toBe('1h');
  });

  it('parses numeric and boolean overrides', () => {
    const result = validateEnv({
      ...validBase,
      NODE_ENV: 'production',
      PORT: '8080',
      DB_SSL: 'true',
      DEFAULT_INSTANCE_LIMIT: '10',
    });

    expect(result.NODE_ENV).toBe('production');
    expect(result.PORT).toBe(8080);
    expect(result.DB_SSL).toBe(true);
    expect(result.DEFAULT_INSTANCE_LIMIT).toBe(10);
  });

  it('rejects missing DATABASE_URL', () => {
    expect(() => validateEnv({ JWT_SECRET: validBase.JWT_SECRET })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('rejects JWT_SECRET shorter than 32 characters', () => {
    expect(() =>
      validateEnv({
        DATABASE_URL: validBase.DATABASE_URL,
        JWT_SECRET: 'too-short',
      }),
    ).toThrow(/at least 32 characters/);
  });

  it('rejects non-positive DEFAULT_INSTANCE_LIMIT', () => {
    expect(() =>
      validateEnv({
        ...validBase,
        DEFAULT_INSTANCE_LIMIT: '0',
      }),
    ).toThrow(/Invalid environment configuration/);
  });

  it('rejects setting ADMIN_EMAIL without ADMIN_PASSWORD', () => {
    expect(() =>
      validateEnv({
        ...validBase,
        ADMIN_EMAIL: 'admin@example.com',
      }),
    ).toThrow(/ADMIN_EMAIL and ADMIN_PASSWORD must both be set together/);
  });

  it('accepts ADMIN_EMAIL and ADMIN_PASSWORD when both are valid', () => {
    const result = validateEnv({
      ...validBase,
      ADMIN_EMAIL: 'Admin@Example.com',
      ADMIN_PASSWORD: 'AdminPassword123!',
    });
    expect(result.ADMIN_EMAIL).toBe('admin@example.com');
    expect(result.ADMIN_PASSWORD).toBe('AdminPassword123!');
  });

  it('rejects ADMIN_PASSWORD shorter than 12 characters', () => {
    expect(() =>
      validateEnv({ ...validBase, ADMIN_EMAIL: 'a@example.com', ADMIN_PASSWORD: 'short12' }),
    ).toThrow(/at least 12 characters/);
  });

  it('parses booleans strictly instead of silently treating typos as false', () => {
    expect(validateEnv({ ...validBase, DB_SSL: 'TRUE' }).DB_SSL).toBe(true);
    expect(validateEnv({ ...validBase, DB_SSL: '1' }).DB_SSL).toBe(true);
    expect(validateEnv({ ...validBase, DB_SSL: 'off' }).DB_SSL).toBe(false);
    expect(() => validateEnv({ ...validBase, DB_SSL: 'ture' })).toThrow(/DB_SSL/);
  });

  it('treats blank numeric values as defaults and rejects non-numeric ones', () => {
    expect(validateEnv({ ...validBase, PORT: '', THROTTLE_LIMIT: ' ' })).toMatchObject({
      PORT: 3000,
      THROTTLE_LIMIT: 60,
    });
    expect(() => validateEnv({ ...validBase, PORT: '80abc' })).toThrow(/PORT/);
  });

  it('treats a blank DATABASE_URL_UNPOOLED as unset', () => {
    expect(validateEnv({ ...validBase, DATABASE_URL_UNPOOLED: '' }).DATABASE_URL_UNPOOLED).toBeUndefined();
  });

  it('rejects a DATABASE_URL that is not a postgres URL', () => {
    expect(() => validateEnv({ ...validBase, DATABASE_URL: 'mysql://x@y/z' })).toThrow(/DATABASE_URL/);
  });

  it('validates JWT_EXPIRES_IN so a typo cannot break every login at runtime', () => {
    expect(validateEnv({ ...validBase, JWT_EXPIRES_IN: '15m' }).JWT_EXPIRES_IN).toBe('15m');
    expect(validateEnv({ ...validBase, JWT_EXPIRES_IN: '3600' }).JWT_EXPIRES_IN).toBe('3600');
    expect(() => validateEnv({ ...validBase, JWT_EXPIRES_IN: '1 hour' })).toThrow(/JWT_EXPIRES_IN/);
  });

  it('disables Swagger by default in production but honours an explicit opt-in', () => {
    expect(validateEnv({ ...validBase, NODE_ENV: 'production' }).SWAGGER_ENABLED).toBe(false);
    expect(validateEnv({ ...validBase, NODE_ENV: 'development' }).SWAGGER_ENABLED).toBe(true);
    expect(
      validateEnv({ ...validBase, NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED,
    ).toBe(true);
  });

  it('refuses the example placeholder JWT secret in production only', () => {
    expect(() =>
      validateEnv({ ...validBase, NODE_ENV: 'production', JWT_SECRET: PLACEHOLDER_JWT_SECRET }),
    ).toThrow(/placeholder/);
    expect(() => validateEnv({ ...validBase, JWT_SECRET: PLACEHOLDER_JWT_SECRET })).not.toThrow();
  });

  it('defaults the self-deactivation cooldown to disabled', () => {
    expect(validateEnv(validBase).SELF_DEACTIVATION_COOLDOWN_SECONDS).toBe(0);
    expect(
      validateEnv({ ...validBase, SELF_DEACTIVATION_COOLDOWN_SECONDS: '900' })
        .SELF_DEACTIVATION_COOLDOWN_SECONDS,
    ).toBe(900);
  });
});
