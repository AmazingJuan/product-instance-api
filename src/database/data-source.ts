import { DataSource, DataSourceOptions } from 'typeorm';
import { ProductInstance } from '../instances/entities/product-instance.entity';
import { User } from '../users/entities/user.entity';
import { InitialSchema1740000000000 } from './migrations/1740000000000-InitialSchema';

export function buildDataSourceOptions(
  databaseUrl: string,
  sslEnabled: boolean,
): DataSourceOptions {
  const requiresSsl = sslEnabled || /[?&]sslmode=(require|verify-ca|verify-full)/i.test(databaseUrl);
  const isPooledEndpoint = /-pooler\./i.test(databaseUrl);

  return {
    type: 'postgres',
    url: databaseUrl,
    ssl: requiresSsl ? { rejectUnauthorized: false } : false,
    entities: [User, ProductInstance],
    migrations: [InitialSchema1740000000000],
    synchronize: false,
    extra: {
      max: isPooledEndpoint ? 10 : 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      query_timeout: 10_000,
      ...(!isPooledEndpoint ? { statement_timeout: 10_000, lock_timeout: 5_000 } : {}),
    },
  };
}

// Prefer direct/unpooled connection for TypeORM CLI migrations (required by PgBouncer / Neon pooler).
const migrationDatabaseUrl =
  process.env.DATABASE_URL_UNPOOLED ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5432/product_instances';
const sslEnabled = process.env.DB_SSL === 'true';

export default new DataSource(buildDataSourceOptions(migrationDatabaseUrl, sslEnabled));
