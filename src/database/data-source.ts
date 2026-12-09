import { existsSync } from 'fs';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions, migrationConnectionConfig } from './data-source.options';

function loadLocalEnvFile(): void {
  // Convenience for local CLI usage; in containers the variables come from the environment.
  if (process.env.NODE_ENV !== 'production' && existsSync('.env')) {
    process.loadEnvFile('.env');
  }
}

export function createMigrationDataSource(): DataSource {
  loadLocalEnvFile();
  return new DataSource(buildDataSourceOptions(migrationConnectionConfig()));
}

// Default export consumed by the TypeORM CLI (`typeorm -d <this file>`); not imported by the app.
export default createMigrationDataSource();
