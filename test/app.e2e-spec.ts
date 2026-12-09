import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { ErrorCode } from '../src/common/constants/error-codes';
import { Role } from '../src/common/constants/roles';
import { InstanceStatus } from '../src/instances/entities/product-instance.entity';
import { User } from '../src/users/entities/user.entity';

interface AuthPayload {
  accessToken: string;
  user: {
    id: string;
    email: string;
    role: Role;
    instanceLimit: number;
  };
}

describe('Product Instance API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureApp(app);
    // Schema is migrated by test/global-setup.ts before any app boots (same order as production).
    await app.init();

    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE product_instances, users RESTART IDENTITY CASCADE');
  });

  afterAll(async () => {
    await app?.close();
  });

  async function registerUser(email: string, password = 'Password123!'): Promise<AuthPayload> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password })
      .expect(201);
    return res.body as AuthPayload;
  }

  async function createAdmin(email = 'admin@example.com'): Promise<AuthPayload> {
    const registered = await registerUser(email, 'AdminPass123!');
    await dataSource
      .getRepository(User)
      .update({ id: registered.user.id }, { role: Role.ADMIN });

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'AdminPass123!' })
      .expect(200);

    return login.body as AuthPayload;
  }

  describe('Health & Auth', () => {
    it('GET /health reports database up and attaches X-Request-Id', async () => {
      const res = await request(app.getHttpServer())
        .get('/health')
        .set('x-request-id', 'trace-123')
        .expect(200);
      expect(res.body).toEqual({ status: 'ok', database: 'up' });
      expect(res.headers['x-request-id']).toBe('trace-123');
    });

    it('GET /health/live responds without touching the database', async () => {
      await request(app.getHttpServer()).get('/health/live').expect(200, { status: 'ok' });
    });

    it('returns a generic NOT_FOUND code (with requestId) for unknown routes', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/does-not-exist')
        .set('x-request-id', 'trace-404')
        .expect(404);
      expect(res.body.code).toBe(ErrorCode.NOT_FOUND);
      expect(res.body.requestId).toBe('trace-404');
    });

    it('rejects passwords longer than the 72-byte bcrypt limit', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: 'long@example.com', password: 'Ä'.repeat(37) }) // 74 bytes, 37 chars
        .expect(400);
    });

    it('registers users with CUSTOMER role, blocks role injection, and returns profile', async () => {
      // Cannot self-assign ADMIN role during public signup
      await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: 'hacker@example.com', password: 'Password123!', role: 'ADMIN' })
        .expect(400);

      const registered = await registerUser('Alice@Example.com');
      expect(registered.user.email).toBe('alice@example.com');
      expect(registered.user.role).toBe(Role.CUSTOMER);
      expect(registered.user.instanceLimit).toBe(3);
      expect('passwordHash' in registered.user).toBe(false);

      // Duplicate email (case-insensitive)
      const dup = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ email: 'alice@example.com', password: 'Password123!' })
        .expect(409);
      expect(dup.body.code).toBe(ErrorCode.EMAIL_ALREADY_EXISTS);

      // Login success
      const login = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ALICE@example.com', password: 'Password123!' })
        .expect(200);
      expect(login.body.accessToken).toBeDefined();
      expect(login.body.user.role).toBe(Role.CUSTOMER);

      // Wrong password & unknown email both return 401 INVALID_CREDENTIALS
      const wrongPass = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'alice@example.com', password: 'WrongPassword!' })
        .expect(401);
      expect(wrongPass.body.code).toBe(ErrorCode.INVALID_CREDENTIALS);

      const unknown = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.com', password: 'Password123!' })
        .expect(401);
      expect(unknown.body.code).toBe(ErrorCode.INVALID_CREDENTIALS);

      // Profile
      const me = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(200);
      expect(me.body).toMatchObject({
        email: 'alice@example.com',
        role: Role.CUSTOMER,
        activeInstances: 0,
        instanceLimit: 3,
      });
    });

    it('blocks unauthenticated and invalid-token requests', async () => {
      await request(app.getHttpServer()).get('/api/v1/instances').expect(401);

      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', 'Bearer not-a-real-jwt')
        .send({ productId: 'plugin-a', instanceKey: 'node-1' })
        .expect(401);
    });
  });

  describe('Normal operations (customer register + admin deactivate)', () => {
    it('registers, lists, fetches, admin-deactivates, and re-registers instances', async () => {
      const customer = await registerUser('owner@example.com');
      const admin = await createAdmin();

      const created = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({
          productId: 'skyblock-core',
          instanceKey: 'eu-node-1',
          name: 'EU Primary',
          metadata: { region: 'eu-west-1', version: '1.2.0' },
        })
        .expect(201);

      expect(created.body).toMatchObject({
        ownerId: customer.user.id,
        productId: 'skyblock-core',
        instanceKey: 'eu-node-1',
        name: 'EU Primary',
        status: InstanceStatus.ACTIVE,
        deactivatedAt: null,
      });

      const listRes = await request(app.getHttpServer())
        .get('/api/v1/instances?status=ACTIVE&productId=skyblock-core&limit=10&offset=0')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .expect(200);
      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.meta).toEqual({ total: 1, limit: 10, offset: 0 });

      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/instances/${created.body.id}`)
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .expect(200);
      expect(getRes.body.id).toBe(created.body.id);

      // Admin deactivates the customer's instance
      const deactivated = await request(app.getHttpServer())
        .post(`/api/v1/instances/${created.body.id}/deactivate`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(200);
      expect(deactivated.body.status).toBe(InstanceStatus.DEACTIVATED);
      expect(deactivated.body.deactivatedAt).not.toBeNull();
      expect(deactivated.body.deactivatedById).toBe(admin.user.id);

      // Re-registering the same productId + instanceKey is allowed after deactivation
      const reregistered = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'skyblock-core', instanceKey: 'eu-node-1' })
        .expect(201);
      expect(reregistered.body.id).not.toBe(created.body.id);
      expect(reregistered.body.status).toBe(InstanceStatus.ACTIVE);

      // Both historical deactivated and new active records exist (with pagination working)
      const all = await request(app.getHttpServer())
        .get('/api/v1/instances?limit=1&offset=0')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .expect(200);
      expect(all.body.data).toHaveLength(1);
      expect(all.body.meta).toEqual({ total: 2, limit: 1, offset: 0 });
    });
  });

  describe('RBAC & ownership authorization checks', () => {
    it('lets owners deactivate their own instances but never other users instances', async () => {
      const alice = await registerUser('alice@example.com');
      const bob = await registerUser('bob@example.com');

      const aliceInstance = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${alice.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'shared-key' })
        .expect(201);

      // Bob CANNOT deactivate Alice's instance
      const otherDeactivate = await request(app.getHttpServer())
        .post(`/api/v1/instances/${aliceInstance.body.id}/deactivate`)
        .set('Authorization', `Bearer ${bob.accessToken}`)
        .expect(403);
      expect(otherDeactivate.body.code).toBe(ErrorCode.INSTANCE_FORBIDDEN);

      // Bob CANNOT read Alice's instance
      const forbiddenGet = await request(app.getHttpServer())
        .get(`/api/v1/instances/${aliceInstance.body.id}`)
        .set('Authorization', `Bearer ${bob.accessToken}`)
        .expect(403);
      expect(forbiddenGet.body.code).toBe(ErrorCode.INSTANCE_FORBIDDEN);

      // Bob CANNOT list Alice's instances by passing her ownerId
      const forbiddenList = await request(app.getHttpServer())
        .get(`/api/v1/instances?ownerId=${alice.user.id}`)
        .set('Authorization', `Bearer ${bob.accessToken}`)
        .expect(403);
      expect(forbiddenList.body.code).toBe(ErrorCode.INSTANCE_FORBIDDEN);

      // Bob's default list does not include Alice's instance
      const bobList = await request(app.getHttpServer())
        .get('/api/v1/instances')
        .set('Authorization', `Bearer ${bob.accessToken}`)
        .expect(200);
      expect(bobList.body.data).toEqual([]);
      expect(bobList.body.meta.total).toBe(0);

      // Bob can register the same productId + instanceKey under his own account
      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${bob.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'shared-key' })
        .expect(201);

      // Alice CAN deactivate her own instance; the actor is recorded for auditing
      const ownDeactivate = await request(app.getHttpServer())
        .post(`/api/v1/instances/${aliceInstance.body.id}/deactivate`)
        .set('Authorization', `Bearer ${alice.accessToken}`)
        .expect(200);
      expect(ownDeactivate.body.status).toBe(InstanceStatus.DEACTIVATED);
      expect(ownDeactivate.body.deactivatedById).toBe(alice.user.id);

      // A second attempt conflicts
      const again = await request(app.getHttpServer())
        .post(`/api/v1/instances/${aliceInstance.body.id}/deactivate`)
        .set('Authorization', `Bearer ${alice.accessToken}`)
        .expect(409);
      expect(again.body.code).toBe(ErrorCode.INSTANCE_ALREADY_DEACTIVATED);
    });

    it('allows admins to inspect all instances and immediately honors role revocations', async () => {
      const alice = await registerUser('alice@example.com');
      const bob = await registerUser('bob@example.com');
      const admin = await createAdmin();

      const aliceInst = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${alice.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'a-1' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${bob.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'b-1' })
        .expect(201);

      // Admin sees all instances across users
      const all = await request(app.getHttpServer())
        .get('/api/v1/instances')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(200);
      expect(all.body.meta.total).toBe(2);

      // Admin can filter by ownerId and view any instance
      const filtered = await request(app.getHttpServer())
        .get(`/api/v1/instances?ownerId=${alice.user.id}`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(200);
      expect(filtered.body.meta.total).toBe(1);

      await request(app.getHttpServer())
        .get(`/api/v1/instances/${aliceInst.body.id}`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(200);

      // If admin role is revoked in DB, their existing token is immediately denied admin actions
      await dataSource
        .getRepository(User)
        .update({ id: admin.user.id }, { role: Role.CUSTOMER });

      const revoked = await request(app.getHttpServer())
        .patch(`/api/v1/users/${alice.user.id}/limit`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ instanceLimit: 10 })
        .expect(403);
      expect(revoked.body.code).toBe(ErrorCode.INSUFFICIENT_ROLE);

      // ...and can no longer deactivate other users' instances
      const revokedDeactivate = await request(app.getHttpServer())
        .post(`/api/v1/instances/${aliceInst.body.id}/deactivate`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(403);
      expect(revokedDeactivate.body.code).toBe(ErrorCode.INSTANCE_FORBIDDEN);
    });
  });

  describe('Configurable instance limits', () => {
    it('enforces default limit and frees slot when admin deactivates an instance', async () => {
      const customer = await registerUser('limited@example.com');
      const admin = await createAdmin();

      const createdIds: string[] = [];
      for (let i = 1; i <= 3; i++) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/instances')
          .set('Authorization', `Bearer ${customer.accessToken}`)
          .send({ productId: 'plugin-a', instanceKey: `node-${i}` })
          .expect(201);
        createdIds.push(res.body.id as string);
      }

      // 4th active instance blocked
      const blocked = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'node-4' })
        .expect(409);
      expect(blocked.body.code).toBe(ErrorCode.INSTANCE_LIMIT_REACHED);

      // Admin deactivates one -> slot opens up for customer
      await request(app.getHttpServer())
        .post(`/api/v1/instances/${createdIds[0]}/deactivate`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'node-4' })
        .expect(201);
    });

    it('allows only admins to configure per-user instance limits via API', async () => {
      const customer = await registerUser('custom-tier@example.com');
      const admin = await createAdmin();

      // Customer cannot raise their own limit
      const denied = await request(app.getHttpServer())
        .patch(`/api/v1/users/${customer.user.id}/limit`)
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ instanceLimit: 100 })
        .expect(403);
      expect(denied.body.code).toBe(ErrorCode.INSUFFICIENT_ROLE);

      // Admin sets user's limit to 1
      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/users/${customer.user.id}/limit`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ instanceLimit: 1 })
        .expect(200);
      expect(updated.body.effectiveInstanceLimit).toBe(1);

      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'only-one' })
        .expect(201);

      const second = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'second-one' })
        .expect(409);
      expect(second.body.code).toBe(ErrorCode.INSTANCE_LIMIT_REACHED);

      // Admin resets user's override back to null (global default = 3)
      const reset = await request(app.getHttpServer())
        .patch(`/api/v1/users/${customer.user.id}/limit`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ instanceLimit: null })
        .expect(200);
      expect(reset.body.effectiveInstanceLimit).toBe(3);
    });
  });

  describe('Duplicate handling & concurrency safety', () => {
    it('handles concurrent duplicate registrations safely (exactly one succeeds)', async () => {
      const { accessToken } = await registerUser('dup-race@example.com');

      const responses = await Promise.all(
        Array.from({ length: 10 }, () =>
          request(app.getHttpServer())
            .post('/api/v1/instances')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ productId: 'plugin-a', instanceKey: 'same-key' }),
        ),
      );

      const created = responses.filter((r) => r.status === 201);
      const conflicts = responses.filter((r) => r.status === 409);

      expect(created).toHaveLength(1);
      expect(conflicts).toHaveLength(9);
      conflicts.forEach((res) => {
        expect(res.body.code).toBe(ErrorCode.INSTANCE_ALREADY_REGISTERED);
      });
    });

    it('enforces instance limit under heavy concurrent registrations', async () => {
      const { accessToken } = await registerUser('limit-race@example.com');

      const responses = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          request(app.getHttpServer())
            .post('/api/v1/instances')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ productId: 'plugin-a', instanceKey: `concurrent-node-${idx}` }),
        ),
      );

      const created = responses.filter((r) => r.status === 201);
      const conflicts = responses.filter((r) => r.status === 409);

      expect(created).toHaveLength(3);
      expect(conflicts).toHaveLength(7);
      conflicts.forEach((res) => {
        expect(res.body.code).toBe(ErrorCode.INSTANCE_LIMIT_REACHED);
      });

      const activeList = await request(app.getHttpServer())
        .get('/api/v1/instances?status=ACTIVE')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(activeList.body.data).toHaveLength(3);
      expect(activeList.body.meta.total).toBe(3);
    });

    it('handles concurrent admin deactivation of the same instance safely', async () => {
      const customer = await registerUser('deact-race@example.com');
      const admin = await createAdmin();

      const instance = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'node-race' })
        .expect(201);

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer())
            .post(`/api/v1/instances/${instance.body.id}/deactivate`)
            .set('Authorization', `Bearer ${admin.accessToken}`),
        ),
      );

      const succeeded = responses.filter((r) => r.status === 200);
      const conflicts = responses.filter((r) => r.status === 409);

      expect(succeeded).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      conflicts.forEach((res) => {
        expect(res.body.code).toBe(ErrorCode.INSTANCE_ALREADY_DEACTIVATED);
      });
    });
  });

  describe('Validation, edge cases & DB constraints', () => {
    it('rejects malformed payloads, unknown fields, and bad UUIDs', async () => {
      const customer = await registerUser('edge@example.com');
      const admin = await createAdmin();

      // Unknown property rejected (forbidNonWhitelisted)
      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'node-1', ownerId: 'spoofed' })
        .expect(400);

      // Invalid characters in productId
      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'bad product!', instanceKey: 'node-1' })
        .expect(400);

      // Non-object metadata (array) and oversized metadata (>4KB)
      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({ productId: 'plugin-a', instanceKey: 'node-1', metadata: ['invalid'] })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({
          productId: 'plugin-a',
          instanceKey: 'node-1',
          metadata: { blob: 'x'.repeat(5000) },
        })
        .expect(400);

      // Malformed JSON body -> 400 VALIDATION_ERROR
      const malformed = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .set('Content-Type', 'application/json')
        .send('{"productId": "broken"')
        .expect(400);
      expect(malformed.body.code).toBe(ErrorCode.VALIDATION_ERROR);

      // Oversized body (>32KB) -> 413 PAYLOAD_TOO_LARGE
      const tooLarge = await request(app.getHttpServer())
        .post('/api/v1/instances')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .send({
          productId: 'plugin-a',
          instanceKey: 'node-1',
          metadata: { pad: 'x'.repeat(40000) },
        })
        .expect(413);
      expect(tooLarge.body.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);

      // Malformed UUID
      await request(app.getHttpServer())
        .get('/api/v1/instances/not-a-uuid')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .expect(400);

      // Valid UUID that doesn't exist
      const notFound = await request(app.getHttpServer())
        .post('/api/v1/instances/00000000-0000-4000-8000-000000000000/deactivate')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(404);
      expect(notFound.body.code).toBe(ErrorCode.INSTANCE_NOT_FOUND);
    });

    it('enforces PostgreSQL check constraints at the database layer', async () => {
      const { user } = await registerUser('constraints@example.com');

      await expect(
        dataSource.query(`UPDATE users SET instance_limit = 0 WHERE id = $1`, [user.id]),
      ).rejects.toThrow(/chk_users_instance_limit_positive/);

      await expect(
        dataSource.query(
          `INSERT INTO product_instances (owner_id, product_id, instance_key, status, deactivated_at)
           VALUES ($1, 'plugin-a', 'bad-state', 'ACTIVE', now())`,
          [user.id],
        ),
      ).rejects.toThrow(/chk_product_instances_status_deactivated_at/);
    });
  });
});
