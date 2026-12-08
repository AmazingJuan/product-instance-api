import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../../common/constants/roles';
import { AuthenticatedRequest } from '../../common/decorators/current-user.decorator';
import { User } from '../../users/entities/user.entity';
import { UsersService } from '../../users/users.service';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: jest.Mocked<Pick<JwtService, 'verifyAsync'>>;
  let usersService: jest.Mocked<Pick<UsersService, 'findById'>>;

  beforeEach(() => {
    jwtService = {
      verifyAsync: jest.fn(),
    };
    usersService = {
      findById: jest.fn(),
    };
    guard = new JwtAuthGuard(
      jwtService as unknown as JwtService,
      usersService as unknown as UsersService,
    );
  });

  function createContext(authorization?: string): {
    context: ExecutionContext;
    request: Partial<AuthenticatedRequest>;
  } {
    const request: Partial<AuthenticatedRequest> = {
      headers: authorization !== undefined ? { authorization } : {},
    };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;

    return { context, request };
  }

  it('allows valid bearer token and attaches authoritative DB user with role', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'alice@example.com',
      role: Role.CUSTOMER,
    });
    usersService.findById.mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      role: Role.ADMIN,
    } as User);

    const { context, request } = createContext('Bearer valid-token');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 'user-1',
      email: 'alice@example.com',
      role: Role.ADMIN,
    });
  });

  it('rejects token when user account no longer exists', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'deleted-user',
      email: 'gone@example.com',
      role: Role.CUSTOMER,
    });
    usersService.findById.mockResolvedValue(null);

    const { context } = createContext('Bearer valid-token');

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects missing authorization header', async () => {
    const { context } = createContext();

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects non-bearer authorization scheme', async () => {
    const { context } = createContext('Basic abc123');

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects invalid or expired token', async () => {
    jwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    const { context } = createContext('Bearer expired-token');

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects token with incomplete payload', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: '' });
    const { context } = createContext('Bearer malformed-token');

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });
});
