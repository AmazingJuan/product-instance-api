import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, QueryFailedError, Repository } from 'typeorm';
import { ErrorCode } from '../common/constants/error-codes';
import { Role } from '../common/constants/roles';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { InstanceStatus, ProductInstance } from './entities/product-instance.entity';
import { InstancesService } from './instances.service';

describe('InstancesService', () => {
  let service: InstancesService;
  let dataSource: { transaction: jest.Mock };
  let instancesRepo: jest.Mocked<Pick<Repository<ProductInstance>, 'findAndCount' | 'findOne'>>;
  let manager: {
    createQueryBuilder: jest.Mock;
    findOne: jest.Mock;
    count: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let queryBuilder: {
    setLock: jest.Mock;
    where: jest.Mock;
    getOne: jest.Mock;
  };

  const customerActor: AuthenticatedUser = {
    id: 'user-1',
    email: 'alice@example.com',
    role: Role.CUSTOMER,
  };
  const adminActor: AuthenticatedUser = {
    id: 'admin-1',
    email: 'admin@example.com',
    role: Role.ADMIN,
  };

  beforeEach(() => {
    queryBuilder = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    manager = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      findOne: jest.fn(),
      count: jest.fn(),
      create: jest.fn((_entity, data) => ({ id: 'inst-1', ...data })),
      save: jest.fn((_entity, data) => Promise.resolve(data)),
    };

    dataSource = {
      transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
        cb(manager as unknown as EntityManager),
      ),
    };

    instancesRepo = {
      findAndCount: jest.fn(),
      findOne: jest.fn(),
    };

    const configService = {
      get: jest.fn().mockReturnValue(3),
    } as unknown as ConfigService;

    service = new InstancesService(
      dataSource as unknown as DataSource,
      configService,
      instancesRepo as unknown as Repository<ProductInstance>,
    );
  });

  describe('register', () => {
    const dto = {
      productId: 'skyblock-core',
      instanceKey: 'srv-01',
      name: 'EU Node',
    };

    it('registers a new instance when under limit', async () => {
      queryBuilder.getOne.mockResolvedValue({ id: 'user-1', instanceLimit: null } as User);
      manager.findOne.mockResolvedValue(null);
      manager.count.mockResolvedValue(1);

      const created = await service.register('user-1', dto);

      expect(queryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write');
      expect(created.ownerId).toBe('user-1');
      expect(created.status).toBe(InstanceStatus.ACTIVE);
      expect(created.deactivatedAt).toBeNull();
    });

    it('respects user-specific instanceLimit override', async () => {
      queryBuilder.getOne.mockResolvedValue({ id: 'user-1', instanceLimit: 1 } as User);
      manager.findOne.mockResolvedValue(null);
      manager.count.mockResolvedValue(1);

      await expect(service.register('user-1', dto)).rejects.toMatchObject({
        response: { code: ErrorCode.INSTANCE_LIMIT_REACHED },
      });
    });

    it('rejects when default instance limit is reached', async () => {
      queryBuilder.getOne.mockResolvedValue({ id: 'user-1', instanceLimit: null } as User);
      manager.findOne.mockResolvedValue(null);
      manager.count.mockResolvedValue(3);

      await expect(service.register('user-1', dto)).rejects.toThrow(ConflictException);
    });

    it('rejects duplicate active instance', async () => {
      queryBuilder.getOne.mockResolvedValue({ id: 'user-1', instanceLimit: null } as User);
      manager.findOne.mockResolvedValue({ id: 'existing-1' });

      await expect(service.register('user-1', dto)).rejects.toMatchObject({
        response: { code: ErrorCode.INSTANCE_ALREADY_REGISTERED },
      });
    });

    it('maps PostgreSQL unique violation on active instance index to ConflictException', async () => {
      queryBuilder.getOne.mockResolvedValue({ id: 'user-1', instanceLimit: null } as User);
      manager.findOne.mockResolvedValue(null);
      manager.count.mockResolvedValue(0);

      const pgError = new QueryFailedError(
        'INSERT',
        [],
        Object.assign(new Error('duplicate key value violates unique constraint'), {
          code: '23505',
          constraint: 'uq_product_instances_active_key',
        }),
      );
      manager.save.mockRejectedValue(pgError);

      await expect(service.register('user-1', dto)).rejects.toMatchObject({
        response: { code: ErrorCode.INSTANCE_ALREADY_REGISTERED },
      });
    });

    it('throws UnauthorizedException if user no longer exists', async () => {
      queryBuilder.getOne.mockResolvedValue(null);

      await expect(service.register('missing-user', dto)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('list', () => {
    it('forbids a customer from filtering by another ownerId', async () => {
      await expect(
        service.list(customerActor, { ownerId: 'other-user', limit: 50, offset: 0 }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows an admin to list across users with optional ownerId filter', async () => {
      instancesRepo.findAndCount.mockResolvedValue([[], 0]);

      const result = await service.list(adminActor, {
        ownerId: 'user-1',
        limit: 20,
        offset: 0,
      });

      expect(instancesRepo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { ownerId: 'user-1' },
          take: 20,
          skip: 0,
        }),
      );
      expect(result.meta).toEqual({ total: 0, limit: 20, offset: 0 });
    });
  });

  describe('findByIdForActor', () => {
    it('returns instance when owned by user', async () => {
      const instance = { id: 'inst-1', ownerId: 'user-1' } as ProductInstance;
      instancesRepo.findOne.mockResolvedValue(instance);

      await expect(service.findByIdForActor(customerActor, 'inst-1')).resolves.toBe(instance);
    });

    it('allows admin to view any user instance', async () => {
      const instance = { id: 'inst-1', ownerId: 'user-1' } as ProductInstance;
      instancesRepo.findOne.mockResolvedValue(instance);

      await expect(service.findByIdForActor(adminActor, 'inst-1')).resolves.toBe(instance);
    });

    it('throws NotFoundException when instance does not exist', async () => {
      instancesRepo.findOne.mockResolvedValue(null);

      await expect(service.findByIdForActor(customerActor, 'missing')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws ForbiddenException when instance belongs to another user', async () => {
      instancesRepo.findOne.mockResolvedValue({
        id: 'inst-1',
        ownerId: 'user-2',
      } as ProductInstance);

      await expect(service.findByIdForActor(customerActor, 'inst-1')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('deactivate', () => {
    it('deactivates an active instance with a row lock', async () => {
      const instance = {
        id: 'inst-1',
        ownerId: 'user-1',
        status: InstanceStatus.ACTIVE,
        deactivatedAt: null,
      } as ProductInstance;
      queryBuilder.getOne.mockResolvedValue(instance);

      const result = await service.deactivate('inst-1');

      expect(queryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write');
      expect(result.status).toBe(InstanceStatus.DEACTIVATED);
      expect(result.deactivatedAt).toBeInstanceOf(Date);
    });

    it('rejects deactivating an already deactivated instance with ConflictException', async () => {
      queryBuilder.getOne.mockResolvedValue({
        id: 'inst-1',
        ownerId: 'user-1',
        status: InstanceStatus.DEACTIVATED,
        deactivatedAt: new Date(),
      } as ProductInstance);

      await expect(service.deactivate('inst-1')).rejects.toMatchObject({
        response: { code: ErrorCode.INSTANCE_ALREADY_DEACTIVATED },
      });
    });

    it('rejects missing instance with NotFoundException', async () => {
      queryBuilder.getOne.mockResolvedValue(null);

      await expect(service.deactivate('missing')).rejects.toThrow(NotFoundException);
    });
  });
});
