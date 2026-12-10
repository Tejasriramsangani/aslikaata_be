import { Controller, Get } from '@nestjs/common';

/**
 * Exposes non-sensitive runtime environment identity so Admin/Customer/Employee
 * frontends can display a STAGING indicator and detect cross-environment mismatches.
 */
@Controller('api/v1/environment')
export class EnvironmentController {
  @Get()
  getEnvironmentIdentity() {
    const env = (process.env.NODE_ENV || 'development').trim().toLowerCase();
    const environment = env === 'production' ? 'production' : env === 'test' ? 'test' : 'development';
    return {
      environment,
      staging: environment !== 'production',
    };
  }
}
