import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { Role } from '../src/common/constants/roles';
import { buildDataSourceOptions } from '../src/database/data-source.options';
import { User } from '../src/users/entities/user.entity';

const ADMIN_EMAIL = 'bootstrap-admin@example.com';
const ADMIN_PASSWORD = 'BootstrapAdminPass123!';

/**
 * Boots the real AppModule with ADMIN_EMAIL / ADMIN_PASSWORD set against a migrated database.
 * The env vars must be in place before AppModule is imported, because ConfigModule.forRoot
 * validates and snapshots the environment at import time.
 */
describe('Admin bootstrap on application start (e2e)', () => {
  let AppModule: typeof import('../src/app.module').AppModule;
  let configureApp: typeof import('../src/app.setup').configureApp;
  let db: DataSource;
  const apps: INestApplication[] = [];

  beforeAll(async () => {
    process.env.ADMIN_EMAIL = ADMIN_EMAIL;
    process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
    ({ AppModule } = await import('../src/app.module'));
    ({ configureApp } = await import('../src/app.setup'));

    db = new DataSource(buildDataSourceOptions({ url: process.env.DATABASE_URL as string }));
    await db.initialize();
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE product_instances, users RESTART IDENTITY CASCADE');
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  afterAll(async () => {
    await db?.destroy();
  });

  async function boot(): Promise<INestApplication> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication({ bodyParser: false, logger: false });
    configureApp(app);
    apps.push(app);
    await app.init(); // runs OnApplicationBootstrap hooks
    return app;
  }

  async function adminRows(): Promise<Array<User & { passwordHash: string }>> {
    return db
      .getRepository(User)
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email: ADMIN_EMAIL })
      .getMany() as Promise<Array<User & { passwordHash: string }>>;
  }

  it('creates the admin on first boot of a fresh database and the admin can log in', async () => {
    const app = await boot();

    const rows = await adminRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe(Role.ADMIN);
    await expect(bcrypt.compare(ADMIN_PASSWORD, rows[0].passwordHash)).resolves.toBe(true);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
      .expect(200);
    expect(login.body.user.role).toBe(Role.ADMIN);
  });

  it('is idempotent across restarts and never overwrites the stored password', async () => {
    await boot();
    const [first] = await adminRows();

    await Promise.all(apps.splice(0).map((app) => app.close()));
    await boot(); // simulated restart

    const rows = await adminRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(first.id);
    expect(rows[0].passwordHash).toBe(first.passwordHash);
  });

  it('provisions exactly one admin when several replicas boot concurrently', async () => {
    await Promise.all(Array.from({ length: 4 }, () => boot()));

    const rows = await adminRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe(Role.ADMIN);
  });

  it('does not promote an existing CUSTOMER account that already owns ADMIN_EMAIL', async () => {
    await db.getRepository(User).insert({
      email: ADMIN_EMAIL,
      passwordHash: await bcrypt.hash('SomeoneElsesPassword1!', 4),
      role: Role.CUSTOMER,
      instanceLimit: null,
    });

    await boot();

    const rows = await adminRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe(Role.CUSTOMER);
  });
});
