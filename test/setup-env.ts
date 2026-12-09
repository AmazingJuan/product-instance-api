import { resolveTestDatabaseUrl } from './test-db';

// Hermetic test environment: never inherit deployment settings from the developer's shell.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.JWT_SECRET = 'test-secret-key-at-least-32-characters-long';
process.env.DEFAULT_INSTANCE_LIMIT = '3';
process.env.SELF_DEACTIVATION_COOLDOWN_SECONDS = '0';
process.env.DB_SSL = 'false';

for (const key of ['DATABASE_URL_UNPOOLED', 'DB_SSL_CA', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']) {
  delete process.env[key];
}
