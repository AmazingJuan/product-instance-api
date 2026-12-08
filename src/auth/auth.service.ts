import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { QueryFailedError, Repository } from 'typeorm';
import { ErrorCode } from '../common/constants/error-codes';
import { Role } from '../common/constants/roles';
import {
  InstanceStatus,
  ProductInstance,
} from '../instances/entities/product-instance.entity';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';

// Precomputed valid bcrypt hash used to keep login timing consistent for unknown emails.
const DUMMY_PASSWORD_HASH =
  '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

export interface AuthResponse {
  accessToken: string;
  user: {
    id: string;
    email: string;
    role: Role;
    instanceLimit: number;
    createdAt: Date;
  };
}

export interface UserProfileResponse {
  id: string;
  email: string;
  role: Role;
  activeInstances: number;
  instanceLimit: number;
  createdAt: Date;
}

@Injectable()
export class AuthService {
  private readonly defaultInstanceLimit: number;
  private readonly bcryptRounds: number;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectRepository(ProductInstance)
    private readonly instancesRepo: Repository<ProductInstance>,
  ) {
    this.defaultInstanceLimit = this.configService.get<number>('DEFAULT_INSTANCE_LIMIT', 3);
    this.bcryptRounds = this.configService.get<string>('NODE_ENV') === 'test' ? 6 : 12;
  }

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException({
        code: ErrorCode.EMAIL_ALREADY_EXISTS,
        message: 'A user with this email already exists',
      });
    }

    const passwordHash = await bcrypt.hash(dto.password, this.bcryptRounds);

    let user: User;
    try {
      user = await this.usersService.create({
        email: dto.email,
        passwordHash,
        role: Role.CUSTOMER,
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: ErrorCode.EMAIL_ALREADY_EXISTS,
          message: 'A user with this email already exists',
        });
      }
      throw error;
    }

    return this.buildAuthResponse(user);
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.usersService.findByEmailWithPassword(dto.email);
    const hashToCompare = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const isPasswordValid = await bcrypt.compare(dto.password, hashToCompare);

    if (!user || !isPasswordValid) {
      throw new UnauthorizedException({
        code: ErrorCode.INVALID_CREDENTIALS,
        message: 'Invalid email or password',
      });
    }

    return this.buildAuthResponse(user);
  }

  async getProfile(userId: string): Promise<UserProfileResponse> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'User account not found',
      });
    }

    const activeInstances = await this.instancesRepo.count({
      where: { ownerId: user.id, status: InstanceStatus.ACTIVE },
    });

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      activeInstances,
      instanceLimit: user.instanceLimit ?? this.defaultInstanceLimit,
      createdAt: user.createdAt,
    };
  }

  private async buildAuthResponse(user: User): Promise<AuthResponse> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };

    const accessToken = await this.jwtService.signAsync(payload);

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        instanceLimit: user.instanceLimit ?? this.defaultInstanceLimit,
        createdAt: user.createdAt,
      },
    };
  }

  private isUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }
    const driverError = (error as QueryFailedError & { driverError?: { code?: string } })
      .driverError;
    return driverError?.code === '23505';
  }
}
