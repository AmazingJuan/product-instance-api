import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QueryFailedError } from 'typeorm';
import { Role } from '../common/constants/roles';
import { UsersService } from '../users/users.service';
import { PasswordService } from './password.service';

/**
 * Provisions the initial admin from ADMIN_EMAIL / ADMIN_PASSWORD on boot.
 *
 * - Idempotent: an existing admin is left untouched (its password is never overwritten, so
 *   rotating the password in the app is not undone by a restart).
 * - Concurrency-safe: replicas booting simultaneously race on the unique email constraint and the
 *   losers treat the 23505 violation as "already provisioned".
 * - Never promotes an existing non-admin account: if someone registered the admin email through
 *   public signup first, a loud warning is logged instead of silently granting them admin rights.
 *
 * Requires the schema to exist: migrations must run before the application boots.
 */
@Injectable()
export class AdminBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly passwordService: PasswordService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const adminEmail = this.configService.get<string>('ADMIN_EMAIL');
    const adminPassword = this.configService.get<string>('ADMIN_PASSWORD');

    if (!adminEmail || !adminPassword) {
      return;
    }

    const existing = await this.usersService.findByEmail(adminEmail);
    if (existing) {
      this.warnIfNotAdmin(existing.role, adminEmail);
      return;
    }

    const passwordHash = await this.passwordService.hash(adminPassword);

    try {
      await this.usersService.create({ email: adminEmail, passwordHash, role: Role.ADMIN });
      this.logger.log(`Provisioned initial admin user: ${adminEmail}`);
    } catch (error) {
      if (!this.isUniqueViolation(error)) {
        throw error;
      }
      // Another replica created it between our lookup and insert.
      const winner = await this.usersService.findByEmail(adminEmail);
      if (winner) {
        this.warnIfNotAdmin(winner.role, adminEmail);
      }
    }
  }

  private warnIfNotAdmin(role: Role, email: string): void {
    if (role !== Role.ADMIN) {
      this.logger.warn(
        `ADMIN_EMAIL ${email} belongs to an existing ${role} account; it was NOT promoted. ` +
          'Promote it manually or configure a different ADMIN_EMAIL.',
      );
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === '23505'
    );
  }
}
