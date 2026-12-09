import {
  ArgumentsHost,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { ErrorCode } from '../constants/error-codes';
import { AllExceptionsFilter } from './all-exceptions.filter';

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  function run(exception: unknown, requestId?: string) {
    const json = jest.fn();
    const response = {
      headersSent: false,
      status: jest.fn().mockReturnThis(),
      json,
      getHeader: jest.fn().mockReturnValue(requestId),
    };
    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => ({ method: 'GET', url: '/x', originalUrl: '/x' }),
      }),
    } as unknown as ArgumentsHost;

    jest.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);
    filter.catch(exception, host);
    return { status: response.status.mock.calls[0][0] as number, body: json.mock.calls[0][0] };
  }

  function pgError(code: string, constraint?: string): QueryFailedError {
    return new QueryFailedError('SQL', [], Object.assign(new Error('db'), { code, constraint }));
  }

  it('uses generic codes for unknown routes instead of instance-specific ones', () => {
    expect(run(new NotFoundException('Cannot GET /x')).body.code).toBe(ErrorCode.NOT_FOUND);
    expect(run(new ForbiddenException()).body.code).toBe(ErrorCode.FORBIDDEN);
    expect(run(new ConflictException()).body.code).toBe(ErrorCode.CONFLICT);
    expect(run(new ServiceUnavailableException()).body.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
  });

  it('keeps explicit domain codes from thrown exceptions', () => {
    const { body } = run(
      new NotFoundException({ code: ErrorCode.INSTANCE_NOT_FOUND, message: 'Product instance not found' }),
    );
    expect(body.code).toBe(ErrorCode.INSTANCE_NOT_FOUND);
  });

  it('includes the request id so clients can quote it to support', () => {
    expect(run(new NotFoundException(), 'req-42').body.requestId).toBe('req-42');
  });

  it.each(['55P03', '57014', '40001', '40P01'])('maps transient Postgres error %s to 503', (code) => {
    const { status, body } = run(pgError(code));
    expect(status).toBe(503);
    expect(body.code).toBe(ErrorCode.SERVICE_BUSY);
  });

  it('maps unique violations on known constraints to domain conflicts', () => {
    expect(run(pgError('23505', 'uq_users_email')).body.code).toBe(ErrorCode.EMAIL_ALREADY_EXISTS);
  });

  it('never leaks internal error details', () => {
    const { status, body } = run(new Error('connection string postgres://secret@host'));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('secret');
  });
});
