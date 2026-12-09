import { DataSourceOptions } from 'typeorm';
import { ProductInstance } from '../instances/entities/product-instance.entity';
import { User } from '../users/entities/user.entity';
import { InitialSchema1740000000000 } from './migrations/1740000000000-InitialSchema';
import { InstanceDeactivationAudit1740000000001 } from './migrations/1740000000001-InstanceDeactivationAudit';

export interface DatabaseConnectionConfig {
  url: string;
  /** Force TLS even when the URL does not request it. */
  ssl?: boolean;
  /** Optional PEM CA bundle (private/self-signed CAs). Literal `\n` sequences are accepted. */
  sslCa?: string;
}

/**
 * Query-string parameters `pg` derives its own TLS settings from. When present they override the
 * `ssl` object we pass in, so they are stripped and TLS is configured exclusively in code.
 */
const PG_SSL_URL_PARAMS = ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'];

export interface ResolvedConnection {
  url: string;
  ssl: false | { rejectUnauthorized: true; ca?: string };
  pooled: boolean;
}

export function resolveConnection(config: DatabaseConnectionConfig): ResolvedConnection {
  let parsed: URL;
  try {
    parsed = new URL(config.url);
  } catch {
    throw new Error('Database URL is not a valid URL');
  }

  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
  const urlRequestsSsl =
    (sslMode !== undefined && sslMode !== 'disable' && sslMode !== 'allow') ||
    parsed.searchParams.get('ssl') === 'true';

  for (const param of PG_SSL_URL_PARAMS) {
    parsed.searchParams.delete(param);
  }

  const useSsl = Boolean(config.ssl) || urlRequestsSsl;
  const ca = config.sslCa?.replace(/\\n/g, '\n');

  return {
    url: parsed.toString(),
    // Certificates are always verified; trusted public CAs (Neon, RDS, etc.) work out of the box,
    // private CAs are supported through DB_SSL_CA instead of disabling verification.
    ssl: useSsl ? { rejectUnauthorized: true, ...(ca ? { ca } : {}) } : false,
    pooled: /-pooler\./i.test(parsed.hostname),
  };
}

export function buildDataSourceOptions(config: DatabaseConnectionConfig): DataSourceOptions {
  const connection = resolveConnection(config);

  return {
    type: 'postgres',
    url: connection.url,
    ssl: connection.ssl,
    entities: [User, ProductInstance],
    migrations: [InitialSchema1740000000000, InstanceDeactivationAudit1740000000001],
    migrationsTransactionMode: 'each',
    synchronize: false,
    extra: {
      max: connection.pooled ? 10 : 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      query_timeout: 10_000,
      // PgBouncer in transaction mode rejects startup parameters, so only set them on direct connections.
      ...(!connection.pooled ? { statement_timeout: 10_000, lock_timeout: 5_000 } : {}),
    },
  };
}

/**
 * Connection settings for the TypeORM CLI and the migration runner.
 * Prefers the direct (unpooled) URL: migrations take session-level locks that poolers such as
 * PgBouncer / Neon's pooler in transaction mode do not support.
 */
export function migrationConnectionConfig(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseConnectionConfig {
  const url = env.DATABASE_URL_UNPOOLED?.trim() || env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL (or DATABASE_URL_UNPOOLED) must be set to run migrations');
  }

  return {
    url,
    ssl: ['true', '1', 'yes', 'on'].includes((env.DB_SSL ?? '').trim().toLowerCase()),
    sslCa: env.DB_SSL_CA?.trim() || undefined,
  };
}
