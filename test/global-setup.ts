import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../src/database/data-source.options';
import { runMigrationsWithLock } from '../src/database/migrate';
import { resolveTestDatabaseUrl, testDatabaseName } from './test-db';

async function ensureDatabaseExists(url: string): Promise<void> {
  const name = testDatabaseName(url);
  const maintenanceUrl = new URL(url);
  maintenanceUrl.pathname = '/postgres';

  const client = new Client({ connectionString: maintenanceUrl.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) {
      await client.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
    }
  } catch (error) {
    // Concurrent creation (42P04 duplicate_database) is fine.
    if ((error as { code?: string }).code !== '42P04') {
      throw error;
    }
  } finally {
    await client.end();
  }
}

/**
 * Prepares the schema BEFORE any Nest application is created, exactly like production
 * (migrate, then boot). Boot-time hooks such as AdminBootstrapService rely on the schema existing.
 */
export default async function globalSetup(): Promise<void> {
  const url = resolveTestDatabaseUrl();
  await ensureDatabaseExists(url);
  await runMigrationsWithLock(new DataSource(buildDataSourceOptions({ url })));
}
