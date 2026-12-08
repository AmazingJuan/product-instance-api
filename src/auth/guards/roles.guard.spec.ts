import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '../../common/constants/error-codes';
import { Role } from '../../common/constants/roles';
import { AuthenticatedRequest } from '../../common/decorators/current-user.decorator';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: jest.Mocked<Pick<Reflector, 'getAllAndOverride'>>;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    };
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  function createContext(role?: Role): ExecutionContext {
    const request: Partial<AuthenticatedRequest> = role
      ? { user: { id: 'user-1', email: 'user@example.com', role } }
      : {};

    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;
  }

  it('allows access when no roles metadata is defined', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    expect(guard.canActivate(createContext(Role.CUSTOMER))).toBe(true);
  });

  it('allows access when user has required role', () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);

    expect(guard.canActivate(createContext(Role.ADMIN))).toBe(true);
  });

  it('throws ForbiddenException with INSUFFICIENT_ROLE when role does not match', () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ADMIN]);

    expect(() => guard.canActivate(createContext(Role.CUSTOMER))).toThrow(ForbiddenException);
    try {
      guard.canActivate(createContext(Role.CUSTOMER));
    } catch (error) {
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: ErrorCode.INSUFFICIENT_ROLE,
      });
    }
  });

  it('throws ForbiddenException when request has no authenticated user', () => {
    reflector.getAllAndOverride.mockReturnValue([Role.CUSTOMER]);

    expect(() => guard.canActivate(createContext())).toThrow(ForbiddenException);
  });
});
