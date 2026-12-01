import { Controller, Get } from '@nestjs/common';
import { Public } from './common/guards/jwt-auth.guard.js';

@Controller()
export class AppController {
  @Public()
  @Get('health')
  getHealth() {
    return {
      status: 'ok',
      service: 'ASLI KAATA Backend Engine',
      uptimeSeconds: process.uptime(),
      timestamp: new Date().toISOString(),
      ...(process.env.E2E_BROWSER_TESTS === 'true' ? { testIsolation: { confirmed: process.env.E2E_ISOLATION_CONFIRMED === 'true', database: process.env.E2E_DATABASE_NAME } } : {}),
    };
  }

  @Public()
  @Get()
  getRoot() {
    return {
      name: 'ASLI KAATA API',
      version: '1.0.0',
      status: 'running',
    };
  }
}
