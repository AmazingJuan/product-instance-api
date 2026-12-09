import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

// Arbitrary constant shared by every process running migrations against this database.
const MIGRATION_LOCK_KEY = 7_412_903_118;

/**
 * Runs pending migrations while holding a PostgreSQL session advisory lock, so several replicas
 * starting at the same time apply migrations exactly once instead of racing each other.
 */
export async function runMigrationsWithLock(dataSource: DataSource): Promise<string[]> {
  const logger = new Logger('Migrations');
  const initializedHere = !dataSource.isInitialized;
  if (initializedHere) {
    await dataSource.initialize();
  }

  const lockRunner = dataSource.createQueryRunner();
  await lockRunner.connect();
  try {
    // statement_timeout would otherwise abort the wait while another replica is migrating.
    await lockRunner.query('SET statement_timeout = 0');
    await lockRunner.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      const applied = await dataSource.runMigrations({ transaction: 'each' });
      const names = applied.map((migration) => migration.name);
      logger.log(names.length > 0 ? `Applied: ${names.join(', ')}` : 'Schema is up to date');
      return names;
    } finally {
      await lockRunner.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    }
  } finally {
    await lockRunner.release();
    if (initializedHere) {
      await dataSource.destroy();
    }
  }
}

if (require.main === module) {
  // Lazy import so the CLI data source (which reads env at load time) is only built when executed.
  void import('./data-source')
    .then(({ default: dataSource }) => runMigrationsWithLock(dataSource))
    .then(() => process.exit(0))
    .catch((error: unknown) => {
      new Logger('Migrations').error(
        'Migration failed',
        error instanceof Error ? error.stack : String(error),
      );
      process.exit(1);
    });
}
