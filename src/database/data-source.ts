import { DataSource, DataSourceOptions } from 'typeorm';
import { ProductInstance } from '../instances/entities/product-instance.entity';
import { User } from '../users/entities/user.entity';
import { InitialSchema1740000000000 } from './migrations/1740000000000-InitialSchema';

export function buildDataSourceOptions(
  databaseUrl: string,
  sslEnabled: boolean,
): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    ssl: sslEnabled ? { rejectUnauthorized: false } : false,
    entities: [User, ProductInstance],
    migrations: [InitialSchema1740000000000],
    synchronize: false,
    extra: {
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      lock_timeout: 5_000,
    },
  };
}

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/product_instances';
const sslEnabled = process.env.DB_SSL === 'true';

export default new DataSource(buildDataSourceOptions(databaseUrl, sslEnabled));
