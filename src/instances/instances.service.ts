import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, FindOptionsWhere, MoreThan, QueryFailedError, Repository } from 'typeorm';
import { ErrorCode } from '../common/constants/error-codes';
import { Role } from '../common/constants/roles';
import { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { ListInstancesQueryDto } from './dto/list-instances-query.dto';
import { RegisterInstanceDto } from './dto/register-instance.dto';
import { InstanceStatus, ProductInstance } from './entities/product-instance.entity';

export interface PaginatedInstances {
  data: ProductInstance[];
  meta: {
    total: number;
    limit: number;
    offset: number;
  };
}

@Injectable()
export class InstancesService {
  private readonly defaultInstanceLimit: number;
  private readonly selfDeactivationCooldownMs: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    @InjectRepository(ProductInstance)
    private readonly instancesRepo: Repository<ProductInstance>,
  ) {
    this.defaultInstanceLimit = this.configService.get<number>('DEFAULT_INSTANCE_LIMIT', 3);
    this.selfDeactivationCooldownMs =
      this.configService.get<number>('SELF_DEACTIVATION_COOLDOWN_SECONDS', 0) * 1000;
  }

  async register(ownerId: string, dto: RegisterInstanceDto): Promise<ProductInstance> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        // Lock the owner row so concurrent registrations for the same user cannot race past limits.
        const owner = await manager
          .createQueryBuilder(User, 'user')
          .setLock('pessimistic_write')
          .where('user.id = :id', { id: ownerId })
          .getOne();

        if (!owner) {
          throw new UnauthorizedException({
            code: ErrorCode.UNAUTHORIZED,
            message: 'User account not found',
          });
        }

        const existingActive = await manager.findOne(ProductInstance, {
          where: {
            ownerId,
            productId: dto.productId,
            instanceKey: dto.instanceKey,
            status: InstanceStatus.ACTIVE,
          },
        });

        if (existingActive) {
          throw new ConflictException({
            code: ErrorCode.INSTANCE_ALREADY_REGISTERED,
            message: 'An active instance with this product and instance key already exists',
          });
        }

        const effectiveLimit = owner.instanceLimit ?? this.defaultInstanceLimit;
        const activeCount = await manager.count(ProductInstance, {
          where: { ownerId, status: InstanceStatus.ACTIVE },
        });

        if (activeCount >= effectiveLimit) {
          throw new ConflictException({
            code: ErrorCode.INSTANCE_LIMIT_REACHED,
            message: `Active instance limit (${effectiveLimit}) reached`,
          });
        }

        // Slots freed by the owner's own deactivations stay reserved during the cooldown window,
        // so a licence cannot be rotated across more servers than the limit by rapid cycling.
        if (this.selfDeactivationCooldownMs > 0) {
          const coolingDown = await manager.count(ProductInstance, {
            where: {
              ownerId,
              status: InstanceStatus.DEACTIVATED,
              deactivatedById: ownerId,
              deactivatedAt: MoreThan(new Date(Date.now() - this.selfDeactivationCooldownMs)),
            },
          });

          if (activeCount + coolingDown >= effectiveLimit) {
            throw new ConflictException({
              code: ErrorCode.INSTANCE_LIMIT_REACHED,
              message:
                `Active instance limit (${effectiveLimit}) reached: ${coolingDown} recently ` +
                'self-deactivated slot(s) are still in their cooldown period',
            });
          }
        }

        const instance = manager.create(ProductInstance, {
          ownerId,
          productId: dto.productId,
          instanceKey: dto.instanceKey,
          name: dto.name ?? null,
          metadata: dto.metadata ?? null,
          status: InstanceStatus.ACTIVE,
          activatedAt: new Date(),
          deactivatedAt: null,
          deactivatedById: null,
        });

        return await manager.save(ProductInstance, instance);
      });
    } catch (error) {
      if (this.isActiveInstanceUniqueViolation(error)) {
        throw new ConflictException({
          code: ErrorCode.INSTANCE_ALREADY_REGISTERED,
          message: 'An active instance with this product and instance key already exists',
        });
      }
      throw error;
    }
  }

  async list(actor: AuthenticatedUser, query: ListInstancesQueryDto): Promise<PaginatedInstances> {
    const where: FindOptionsWhere<ProductInstance> = {};

    if (actor.role === Role.ADMIN) {
      if (query.ownerId) {
        where.ownerId = query.ownerId;
      }
    } else {
      if (query.ownerId && query.ownerId !== actor.id) {
        throw new ForbiddenException({
          code: ErrorCode.INSTANCE_FORBIDDEN,
          message: 'Customers can only list their own product instances',
        });
      }
      where.ownerId = actor.id;
    }

    if (query.status) {
      where.status = query.status;
    }
    if (query.productId) {
      where.productId = query.productId;
    }

    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    const [data, total] = await this.instancesRepo.findAndCount({
      where,
      // id breaks ties between rows created in the same instant, keeping pages stable.
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
      skip: offset,
    });

    return {
      data,
      meta: { total, limit, offset },
    };
  }

  async findByIdForActor(
    actor: AuthenticatedUser,
    instanceId: string,
  ): Promise<ProductInstance> {
    const instance = await this.instancesRepo.findOne({ where: { id: instanceId } });

    if (!instance) {
      throw new NotFoundException({
        code: ErrorCode.INSTANCE_NOT_FOUND,
        message: 'Product instance not found',
      });
    }

    if (actor.role !== Role.ADMIN && instance.ownerId !== actor.id) {
      throw new ForbiddenException({
        code: ErrorCode.INSTANCE_FORBIDDEN,
        message: 'You do not have permission to access this product instance',
      });
    }

    return instance;
  }

  /** Owners may deactivate their own instances; admins may deactivate any instance. */
  async deactivate(actor: AuthenticatedUser, instanceId: string): Promise<ProductInstance> {
    return this.dataSource.transaction(async (manager) => {
      const instance = await manager
        .createQueryBuilder(ProductInstance, 'instance')
        .setLock('pessimistic_write')
        .where('instance.id = :id', { id: instanceId })
        .getOne();

      if (!instance) {
        throw new NotFoundException({
          code: ErrorCode.INSTANCE_NOT_FOUND,
          message: 'Product instance not found',
        });
      }

      if (actor.role !== Role.ADMIN && instance.ownerId !== actor.id) {
        throw new ForbiddenException({
          code: ErrorCode.INSTANCE_FORBIDDEN,
          message: 'You do not have permission to deactivate this product instance',
        });
      }

      if (instance.status === InstanceStatus.DEACTIVATED) {
        throw new ConflictException({
          code: ErrorCode.INSTANCE_ALREADY_DEACTIVATED,
          message: 'Product instance is already deactivated',
        });
      }

      instance.status = InstanceStatus.DEACTIVATED;
      instance.deactivatedAt = new Date();
      instance.deactivatedById = actor.id;

      return manager.save(ProductInstance, instance);
    });
  }

  private isActiveInstanceUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }
    const driverError = (
      error as QueryFailedError & { driverError?: { code?: string; constraint?: string } }
    ).driverError;

    return (
      driverError?.code === '23505' &&
      driverError?.constraint === 'uq_product_instances_active_key'
    );
  }
}
