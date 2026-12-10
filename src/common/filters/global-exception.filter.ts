import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response, Request } from 'express';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'An unexpected internal error occurred';
    let details: any = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        message = (res as any).message || exception.message;
        details = (res as any).errors || (res as any).details || null;
        // Stable public error codes let booking show the correct serviceability sheet.
        const publicCode = (res as any).code;
        if (typeof publicCode === 'string' && /^(LOCATION_VERIFICATION_REQUIRED|LOCATION_VERIFICATION_EXPIRED|LOCATION_ACCURACY_INSUFFICIENT|PICKUP_ADDRESS_VERIFICATION_REQUIRED|CURRENT_LOCATION_OUTSIDE_SERVICE_AREA|PICKUP_ADDRESS_OUTSIDE_SERVICE_AREA)$/.test(publicCode)) {
          details = { ...(details && !Array.isArray(details) ? details : {}), code: publicCode };
        }
      }
    } else if (typeof exception === 'object' && exception !== null) {
      const err = exception as any;
      if (err.name === 'VersionError') {
        status = HttpStatus.CONFLICT;
        message = 'This record changed while you were working. Refresh and try again.';
      } else if (err.name === 'ValidationError') {
        // Mongoose validation error
        status = HttpStatus.BAD_REQUEST;
        message = 'Validation error occurred';
        details = Object.keys(err.errors || {}).map((field) => ({
          field,
          message: err.errors[field].message,
        }));
      } else if (err.code === 11000) {
        // Mongo duplicate key error
        status = HttpStatus.CONFLICT;
        const field = Object.keys(err.keyPattern || {})[0] || 'record';
        message = `A record with this ${field} already exists.`;
      } else {
        this.logger.error(`Unhandled Exception at ${request.method} ${request.url}:`, err);
      }
    }

    response.status(status).json({
      success: false,
      data: null,
      error: {
        statusCode: status,
        message: typeof message === 'string'
          ? message.replaceAll(/\b\d{9,18}\b/g, '****').replaceAll(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
          : message,
        details,
        path: request.url,
      },
      timestamp: new Date().toISOString(),
    });
  }
}
