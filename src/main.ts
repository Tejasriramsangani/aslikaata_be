import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { AppModule } from './app.module.js';
import { assertPortAvailable, getListenHost, isAddressInUse, portInUseMessage } from './common/startup/port.js';
import { corsOriginCallback } from './common/config/cors-origins.js';
import { validateEnvironmentIsolation } from './common/config/environment-isolation.js';

async function bootstrap() {
  if (process.env.INTEGRATION_LIFECYCLE_TESTS) throw new Error('Integration lifecycle mode requires the separate test-only entry point');
  validateEnvironmentIsolation(process.env);
  const logger = new Logger('Bootstrap');
  const port = Number(process.env.PORT ?? 4000);
  // Browser E2E uses a dedicated local database and must never expose its API
  // beyond loopback. Other startup modes keep the existing Nest default.
  const host = getListenHost(process.env.E2E_BROWSER_TESTS === 'true', process.env.BIND_HOST);
  try {
    await assertPortAvailable(port);
  } catch (error) {
    if (!isAddressInUse(error)) throw error;
    logger.error(portInUseMessage(port));
    process.exitCode = 1;
    return;
  }
  const app = await NestFactory.create(AppModule, { rawBody: true, bodyParser: true });

  app.enableCors({
    origin: corsOriginCallback,
    credentials: true,
    maxAge: 600,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  try {
    if (host) await app.listen(port, host);
    else await app.listen(port);
  } catch (error) {
    // Another process may claim the port between the probe and listen().
    await app.close();
    if (!isAddressInUse(error)) throw error;
    logger.error(portInUseMessage(port));
    process.exitCode = 1;
    return;
  }
  logger.log(`🚀 ASLI KAATA Backend is running on: http://localhost:${port}`);
}

await bootstrap();
