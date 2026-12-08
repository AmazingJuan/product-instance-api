import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { QueryFailedError } from 'typeorm';
import { Role } from '../common/constants/roles';
import { UsersService } from '../users/users.service';

@Injectable()
export class AdminBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const adminEmail = this.configService.get<string>('ADMIN_EMAIL');
    const adminPassword = this.configService.get<string>('ADMIN_PASSWORD');

    if (!adminEmail || !adminPassword) {
      return;
    }

    const existing = await this.usersService.findByEmail(adminEmail);
    if (existing) {
      return;
    }

    const rounds = this.configService.get<string>('NODE_ENV') === 'test' ? 6 : 12;
    const passwordHash = await bcrypt.hash(adminPassword, rounds);

    try {
      await this.usersService.create({
        email: adminEmail,
        passwordHash,
        role: Role.ADMIN,
      });
      this.logger.log(`Provisioned initial admin user: ${adminEmail}`);
    } catch (error) {
      const driverCode =
        error instanceof QueryFailedError
          ? (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code
          : undefined;
      if (driverCode !== '23505') {
        throw error;
      }
    }
  }
}
