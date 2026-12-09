/**
 * Resolves the database used by e2e tests.
 *
 * Deliberately ignores DATABASE_URL: the suite TRUNCATEs tables, so it must never run against a
 * database picked up from a developer's shell or .env. The database name must contain "test"
 * unless E2E_ALLOW_ANY_DATABASE=true is set explicitly.
 */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { parseEnv } from 'util';

/** Reads ONLY TEST_DATABASE_URL from the project .env; nothing else from that file reaches tests. */
function testUrlFromDotEnv(): string | undefined {
  const file = join(__dirname, '..', '.env');
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')).TEST_DATABASE_URL?.trim() : undefined;
}

export const DEFAULT_TEST_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5432/product_instances_test';

export function resolveTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.TEST_DATABASE_URL?.trim() || testUrlFromDotEnv() || DEFAULT_TEST_DATABASE_URL;
  const databaseName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));

  if (!/test/i.test(databaseName) && env.E2E_ALLOW_ANY_DATABASE !== 'true') {
    throw new Error(
      `Refusing to run e2e tests against database "${databaseName}": its name must contain "test" ` +
        '(the suite truncates tables). Point TEST_DATABASE_URL at a dedicated test database.',
    );
  }

  return url;
}

export function testDatabaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}
