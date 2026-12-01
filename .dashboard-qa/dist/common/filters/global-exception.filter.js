var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var GlobalExceptionFilter_1;
import { Catch, HttpException, HttpStatus, Logger, } from '@nestjs/common';
let GlobalExceptionFilter = GlobalExceptionFilter_1 = class GlobalExceptionFilter {
    logger = new Logger(GlobalExceptionFilter_1.name);
    catch(exception, host) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse();
        const request = ctx.getRequest();
        let status = HttpStatus.INTERNAL_SERVER_ERROR;
        let message = 'An unexpected internal error occurred';
        let details = null;
        if (exception instanceof HttpException) {
            status = exception.getStatus();
            const res = exception.getResponse();
            if (typeof res === 'string') {
                message = res;
            }
            else if (typeof res === 'object' && res !== null) {
                message = res.message || exception.message;
                details = res.errors || res.details || null;
            }
        }
        else if (typeof exception === 'object' && exception !== null) {
            const err = exception;
            if (err.name === 'VersionError') {
                status = HttpStatus.CONFLICT;
                message = 'This record changed while you were working. Refresh and try again.';
            }
            else if (err.name === 'ValidationError') {
                status = HttpStatus.BAD_REQUEST;
                message = 'Validation error occurred';
                details = Object.keys(err.errors || {}).map((field) => ({
                    field,
                    message: err.errors[field].message,
                }));
            }
            else if (err.code === 11000) {
                status = HttpStatus.CONFLICT;
                const field = Object.keys(err.keyPattern || {})[0] || 'record';
                message = `A record with this ${field} already exists.`;
            }
            else {
                this.logger.error(`Unhandled Exception at ${request.method} ${request.url}:`, err);
            }
        }
        response.status(status).json({
            success: false,
            data: null,
            error: {
                statusCode: status,
                message,
                details,
                path: request.url,
            },
            timestamp: new Date().toISOString(),
        });
    }
};
GlobalExceptionFilter = GlobalExceptionFilter_1 = __decorate([
    Catch()
], GlobalExceptionFilter);
export { GlobalExceptionFilter };
//# sourceMappingURL=global-exception.filter.js.map