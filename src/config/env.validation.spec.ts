import { validateEnv } from './env.validation';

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
});
