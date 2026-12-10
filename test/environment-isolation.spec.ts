import { describe, expect, it } from 'vitest';
import { assertLiveExternalSideEffectsAllowed, validateEnvironmentIsolation } from '../src/common/config/environment-isolation.js';

describe('Backend Environment Isolation (aslikaata_production / aslikaata_staging)', () => {
  it('allows development/staging with aslikaata_staging and disables live external side effects', () => {
    const res = validateEnvironmentIsolation({
      NODE_ENV: 'development',
      MONGODB_URI: 'mongodb+srv://aslikaata_db_user:pass@asli-kaata-staging.7ixgwds.mongodb.net/aslikaata_staging?authSource=admin',
    });
    expect(res).toEqual({
      nodeEnv: 'development',
      dbName: 'aslikaata_staging',
      liveExternalSideEffectsEnabled: false,
    });
  });

  it('rejects development connecting to aslikaata_production', () => {
    expect(() =>
      validateEnvironmentIsolation({
        NODE_ENV: 'development',
        MONGODB_URI: 'mongodb+srv://aslikaata_prod_user:pass@asli-kaata-staging.7ixgwds.mongodb.net/aslikaata_production?authSource=admin',
      }),
    ).toThrow(/Unsafe development\/staging configuration/);
  });

  it('allows production with aslikaata_production and enables live external side effects', () => {
    const res = validateEnvironmentIsolation({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://aslikaata_prod_user:pass@asli-kaata-staging.7ixgwds.mongodb.net/aslikaata_production?authSource=admin',
    });
    expect(res).toEqual({
      nodeEnv: 'production',
      dbName: 'aslikaata_production',
      liveExternalSideEffectsEnabled: true,
    });
  });

  it('rejects production connecting to aslikaata_staging or isolated_test_db', () => {
    expect(() =>
      validateEnvironmentIsolation({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://aslikaata_db_user:pass@asli-kaata-staging.7ixgwds.mongodb.net/aslikaata_staging',
      }),
    ).toThrow(/Unsafe production configuration/);

    expect(() =>
      validateEnvironmentIsolation({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://127.0.0.1:27017/isolated_test_db',
      }),
    ).toThrow(/Unsafe production configuration/);
  });

  it('rejects test connecting to Atlas SRV or aslikaata_staging', () => {
    expect(() =>
      validateEnvironmentIsolation({
        NODE_ENV: 'test',
        MONGODB_URI: 'mongodb+srv://user:pass@asli-kaata-staging.7ixgwds.mongodb.net/aslikaata_staging',
      }),
    ).toThrow(/Unsafe test configuration/);
  });

  it('allows test with isolated loopback MongoDB', () => {
    const res = validateEnvironmentIsolation({
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/isolated_test_db?replicaSet=testset',
    });
    expect(res).toEqual({
      nodeEnv: 'test',
      dbName: 'isolated_test_db',
      liveExternalSideEffectsEnabled: false,
    });
  });

  it('blocks live external side effects in development and test, allows in production', () => {
    expect(() => assertLiveExternalSideEffectsAllowed('SMS_OTP', { NODE_ENV: 'development' })).toThrow(
      /Blocked live external operation "SMS_OTP"/,
    );
    expect(() => assertLiveExternalSideEffectsAllowed('LIVE_PAYOUT', { NODE_ENV: 'test' })).toThrow(
      /Blocked live external operation "LIVE_PAYOUT"/,
    );
    expect(() => assertLiveExternalSideEffectsAllowed('SMS_OTP', { NODE_ENV: 'production' })).not.toThrow();
  });
});
