import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ErrorCode } from '../common/constants/error-codes';
import { Role } from '../common/constants/roles';
import { User } from './entities/user.entity';

export interface UserLimitResponse {
  id: string;
  email: string;
  role: Role;
  instanceLimit: number | null;
  effectiveInstanceLimit: number;
}

@Injectable()
export class UsersService {
  private readonly defaultInstanceLimit: number;

  constructor(
    @InjectRepository(User)
    private readonly usersRepo: Repository<User>,
    private readonly configService: ConfigService,
  ) {
    this.defaultInstanceLimit = this.configService.get<number>('DEFAULT_INSTANCE_LIMIT', 3);
  }

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepo.findOne({ where: { email: email.trim().toLowerCase() } });
  }

  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.usersRepo
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email: email.trim().toLowerCase() })
      .getOne();
  }

  findById(id: string): Promise<User | null> {
    return this.usersRepo.findOne({ where: { id } });
  }

  async create(data: { email: string; passwordHash: string; role?: Role }): Promise<User> {
    const user = this.usersRepo.create({
      email: data.email.trim().toLowerCase(),
      passwordHash: data.passwordHash,
      role: data.role ?? Role.CUSTOMER,
      instanceLimit: null,
    });
    return this.usersRepo.save(user);
  }

  async updateInstanceLimit(
    userId: string,
    instanceLimit: number | null,
  ): Promise<UserLimitResponse> {
    const user = await this.findById(userId);
    if (!user) {
      throw new NotFoundException({
        code: ErrorCode.USER_NOT_FOUND,
        message: 'User not found',
      });
    }

    user.instanceLimit = instanceLimit;
    const saved = await this.usersRepo.save(user);

    return {
      id: saved.id,
      email: saved.email,
      role: saved.role,
      instanceLimit: saved.instanceLimit,
      effectiveInstanceLimit: saved.instanceLimit ?? this.defaultInstanceLimit,
    };
  }
}
