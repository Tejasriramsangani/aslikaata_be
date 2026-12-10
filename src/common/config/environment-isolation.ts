export type AppEnvironment = 'development' | 'test' | 'production';

export interface EnvironmentIsolationResult {
  nodeEnv: AppEnvironment;
  dbName: string;
  liveExternalSideEffectsEnabled: boolean;
}

function extractMongoDbName(uri: string): string {
  const withoutQuery = uri.split('?')[0] || '';
  const match = withoutQuery.match(/\/([^/]+)$/);
  return (match?.[1] || '').trim();
}

/**
 * Validates environment isolation before NestJS initializes MongoDB, seeding, or external providers.
 */
export function validateEnvironmentIsolation(
  env: Record<string, string | undefined>,
): EnvironmentIsolationResult {
  const rawEnv = (env.NODE_ENV || 'development').trim().toLowerCase();
  if (rawEnv !== 'development' && rawEnv !== 'test' && rawEnv !== 'production') {
    throw new Error(
      `Invalid NODE_ENV "${env.NODE_ENV}". Expected one of: development, test, production.`,
    );
  }
  const nodeEnv: AppEnvironment = rawEnv;
  const mongoUri = (env.MONGODB_URI || '').trim();
  if (!mongoUri) {
    throw new Error(`MONGODB_URI is required for NODE_ENV=${nodeEnv}.`);
  }
  const dbName = extractMongoDbName(mongoUri);
  if (!dbName) {
    throw new Error(`MONGODB_URI must specify an explicit database name for NODE_ENV=${nodeEnv}.`);
  }

  const lowerDb = dbName.toLowerCase();

  if (nodeEnv === 'development') {
    if (lowerDb !== 'aslikaata_staging') {
      throw new Error(
        `Unsafe development/staging configuration: NODE_ENV=development must connect to "aslikaata_staging" (received "${dbName}").`,
      );
    }
  } else if (nodeEnv === 'production') {
    if (lowerDb !== 'aslikaata_production') {
      throw new Error(
        `Unsafe production configuration: NODE_ENV=production must connect to "aslikaata_production" (received "${dbName}").`,
      );
    }
  } else if (nodeEnv === 'test') {
    const isLoopback = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:|\/)/i.test(mongoUri);
    if (!isLoopback || lowerDb === 'aslikaata_staging' || lowerDb === 'aslikaata_production' || lowerDb.includes('prod')) {
      throw new Error(
        `Unsafe test configuration: NODE_ENV=test must use an isolated loopback MongoDB database (received "${dbName}").`,
      );
    }
  }

  return {
    nodeEnv,
    dbName,
    liveExternalSideEffectsEnabled: nodeEnv === 'production',
  };
}

/**
 * Blocks live external side effects (SMS, WhatsApp, Push, Live Payouts) in development and test.
 */
export function assertLiveExternalSideEffectsAllowed(
  operation: string,
  env: Record<string, string | undefined> = process.env,
): void {
  const rawEnv = (env.NODE_ENV || 'development').trim().toLowerCase();
  if (rawEnv !== 'production') {
    throw new Error(
      `Blocked live external operation "${operation}" in NODE_ENV=${rawEnv}. Live external side effects are permitted only in production.`,
    );
  }
}
