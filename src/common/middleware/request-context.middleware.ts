import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';

const logger = new Logger('HTTP');

export function createRequestContextMiddleware(enableAccessLog: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incomingId = req.header('x-request-id');
    const requestId =
      incomingId && /^[a-zA-Z0-9._-]{1,64}$/.test(incomingId) ? incomingId : randomUUID();

    res.setHeader('x-request-id', requestId);

    if (enableAccessLog) {
      const start = Date.now();
      res.on('finish', () => {
        const durationMs = Date.now() - start;
        logger.log(
          `${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs}ms [${requestId}]`,
        );
      });
    }

    next();
  };
}
