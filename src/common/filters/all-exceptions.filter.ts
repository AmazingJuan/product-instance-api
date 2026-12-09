import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { ErrorCode } from '../constants/error-codes';

interface PgDriverError {
  code?: string;
  constraint?: string;
}

interface HttpExceptionBody {
  message?: string | string[];
  code?: string;
  error?: string;
}

interface BodyParserError {
  status?: number;
  statusCode?: number;
  type?: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const resolved = this.resolveException(exception);

    const requestIdHeader = response.getHeader('x-request-id');
    const requestId = typeof requestIdHeader === 'string' ? requestIdHeader : undefined;

    if (resolved.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `Unhandled exception on ${request.method} ${request.originalUrl ?? request.url}` +
          (requestId ? ` [${requestId}]` : ''),
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    if (response.headersSent) {
      return;
    }

    response.status(resolved.statusCode).json({
      statusCode: resolved.statusCode,
      code: resolved.code,
      message: resolved.message,
      timestamp: new Date().toISOString(),
      path: request.originalUrl ?? request.url,
      ...(requestId ? { requestId } : {}),
    });
  }

  private resolveException(exception: unknown): {
    statusCode: number;
    code: string;
    message: string | string[];
  } {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const body = exception.getResponse();

      if (typeof body === 'object' && body !== null) {
        const parsed = body as HttpExceptionBody;
        return {
          statusCode,
          code: parsed.code ?? this.defaultCodeForStatus(statusCode),
          message: parsed.message ?? exception.message,
        };
      }

      return {
        statusCode,
        code: this.defaultCodeForStatus(statusCode),
        message: typeof body === 'string' ? body : exception.message,
      };
    }

    if (exception instanceof QueryFailedError) {
      return this.mapDatabaseError(exception);
    }

    const bodyParserError = this.mapBodyParserError(exception);
    if (bodyParserError) {
      return bodyParserError;
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred',
    };
  }

  private mapBodyParserError(exception: unknown): {
    statusCode: number;
    code: string;
    message: string;
  } | null {
    if (typeof exception !== 'object' || exception === null) {
      return null;
    }
    const err = exception as BodyParserError;
    if (err.type === 'entity.too.large' || err.status === HttpStatus.PAYLOAD_TOO_LARGE) {
      return {
        statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
        code: ErrorCode.PAYLOAD_TOO_LARGE,
        message: 'Request payload is too large',
      };
    }
    if (err.type === 'entity.parse.failed') {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Malformed JSON request body',
      };
    }
    return null;
  }

  private mapDatabaseError(error: QueryFailedError): {
    statusCode: number;
    code: string;
    message: string;
  } {
    const pgError = (error as QueryFailedError & { driverError?: PgDriverError }).driverError;

    switch (pgError?.code) {
      case '23505': {
        if (pgError.constraint === 'uq_product_instances_active_key') {
          return {
            statusCode: HttpStatus.CONFLICT,
            code: ErrorCode.INSTANCE_ALREADY_REGISTERED,
            message: 'An active instance with this product and instance key already exists',
          };
        }
        if (pgError.constraint === 'uq_users_email') {
          return {
            statusCode: HttpStatus.CONFLICT,
            code: ErrorCode.EMAIL_ALREADY_EXISTS,
            message: 'A user with this email already exists',
          };
        }
        return {
          statusCode: HttpStatus.CONFLICT,
          code: ErrorCode.DATABASE_CONSTRAINT_VIOLATION,
          message: 'Resource already exists',
        };
      }
      case '23503':
      case '23514':
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          code: ErrorCode.DATABASE_CONSTRAINT_VIOLATION,
          message: 'Request violates a database constraint',
        };
      case '22P02':
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Invalid identifier format',
        };
      case '55P03': // lock_not_available (lock_timeout)
      case '57014': // query_canceled (statement_timeout)
      case '40001': // serialization_failure
      case '40P01': // deadlock_detected
        return {
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          code: ErrorCode.SERVICE_BUSY,
          message: 'Resource is temporarily busy, please retry',
        };
      default:
        return {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          code: ErrorCode.INTERNAL_ERROR,
          message: 'An unexpected error occurred',
        };
    }
  }

  private defaultCodeForStatus(statusCode: number): string {
    switch (statusCode) {
      case HttpStatus.BAD_REQUEST:
        return ErrorCode.VALIDATION_ERROR;
      case HttpStatus.UNAUTHORIZED:
        return ErrorCode.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ErrorCode.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ErrorCode.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ErrorCode.CONFLICT;
      case HttpStatus.PAYLOAD_TOO_LARGE:
        return ErrorCode.PAYLOAD_TOO_LARGE;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ErrorCode.RATE_LIMIT_EXCEEDED;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ErrorCode.SERVICE_UNAVAILABLE;
      default:
        return ErrorCode.INTERNAL_ERROR;
    }
  }
}
