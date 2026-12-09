import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';

/** bcrypt only uses the first 72 bytes of its input; longer passwords are rejected at the DTO layer. */
export const BCRYPT_MAX_PASSWORD_BYTES = 72;

const PRODUCTION_COST = 12;
const TEST_COST = 4;

@Injectable()
export class PasswordService {
  private readonly cost: number;
  private dummyHash?: Promise<string>;

  constructor(configService: ConfigService) {
    this.cost = configService.get<string>('NODE_ENV') === 'test' ? TEST_COST : PRODUCTION_COST;
  }

  hash(password: string): Promise<string> {
    return bcrypt.hash(password, this.cost);
  }

  /**
   * Compares against the stored hash, or against a dummy hash with the *same* cost factor when the
   * user does not exist, so response timing does not reveal which emails are registered.
   */
  async verify(password: string, hash: string | null | undefined): Promise<boolean> {
    const target = hash ?? (await this.getDummyHash());
    const matches = await bcrypt.compare(password, target);
    return Boolean(hash) && matches;
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= bcrypt.hash('dummy-password-for-timing-equalization', this.cost);
    return this.dummyHash;
  }
}
