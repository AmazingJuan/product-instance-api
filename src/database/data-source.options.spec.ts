import {
  buildDataSourceOptions,
  migrationConnectionConfig,
  resolveConnection,
} from './data-source.options';

describe('resolveConnection', () => {
  it('disables TLS for plain local URLs', () => {
    const result = resolveConnection({ url: 'postgresql://u:p@localhost:5432/db' });
    expect(result.ssl).toBe(false);
    expect(result.pooled).toBe(false);
  });

  it('verifies certificates whenever TLS is enabled via DB_SSL', () => {
    const result = resolveConnection({ url: 'postgresql://u:p@db.example.com/db', ssl: true });
    expect(result.ssl).toEqual({ rejectUnauthorized: true });
  });

  it('enables verified TLS when the URL asks for it and strips pg-overriding SSL params', () => {
    const result = resolveConnection({
      url: 'postgresql://u:p@ep-x-pooler.us-east-1.aws.neon.tech/db?sslmode=require&channel_binding=require',
    });

    expect(result.ssl).toEqual({ rejectUnauthorized: true });
    expect(result.pooled).toBe(true);
    // sslmode would override our `ssl` object inside pg, so it must be removed...
    expect(result.url).not.toContain('sslmode');
    // ...while unrelated parameters are preserved.
    expect(result.url).toContain('channel_binding=require');
  });

  it('respects sslmode=disable', () => {
    expect(resolveConnection({ url: 'postgresql://u:p@h/db?sslmode=disable' }).ssl).toBe(false);
  });

  it('passes a custom CA, accepting escaped newlines from single-line env vars', () => {
    const result = resolveConnection({
      url: 'postgresql://u:p@h/db',
      ssl: true,
      sslCa: '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
    });
    expect(result.ssl).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
    });
  });

  it('rejects malformed URLs without echoing credentials', () => {
    expect(() => resolveConnection({ url: 'not a url secret-password' })).toThrow(
      /^Database URL is not a valid URL$/,
    );
  });
});

describe('buildDataSourceOptions', () => {
  it('skips startup timeouts on pooled endpoints (PgBouncer rejects them)', () => {
    const pooled = buildDataSourceOptions({ url: 'postgresql://u:p@ep-x-pooler.neon.tech/db' });
    const direct = buildDataSourceOptions({ url: 'postgresql://u:p@ep-x.neon.tech/db' });

    expect((pooled as { extra: Record<string, unknown> }).extra.statement_timeout).toBeUndefined();
    expect((direct as { extra: Record<string, unknown> }).extra.statement_timeout).toBe(10_000);
    expect(direct.synchronize).toBe(false);
  });
});

describe('migrationConnectionConfig', () => {
  it('prefers the unpooled URL and ignores a blank one', () => {
    expect(
      migrationConnectionConfig({ DATABASE_URL: 'postgres://pooled', DATABASE_URL_UNPOOLED: 'postgres://direct' })
        .url,
    ).toBe('postgres://direct');
    expect(
      migrationConnectionConfig({ DATABASE_URL: 'postgres://pooled', DATABASE_URL_UNPOOLED: '  ' }).url,
    ).toBe('postgres://pooled');
  });

  it('fails loudly instead of falling back to hardcoded credentials', () => {
    expect(() => migrationConnectionConfig({})).toThrow(/DATABASE_URL/);
  });
});
