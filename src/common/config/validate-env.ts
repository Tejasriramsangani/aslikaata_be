import { validateSessionConfiguration } from '../../modules/identity/session-policy.js';

/**
 * Boot-time check for the single `.env` file. The app takes every secret and connection string from
 * there only (no built-in fallbacks), so a missing value stops startup with a clear message instead of
 * silently running with a public default key or a different database.
 */
const REQUIRED = [
  ['MONGODB_URI', 'MongoDB connection string'],
  ['JWT_ACCESS_SECRET', 'secret used to sign access tokens'],
  ['ENCRYPTION_MASTER_KEY', '64 hex characters (32 bytes) used to encrypt KYC identifiers'],
] as const;

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  validateSessionConfiguration((name) => {
    const value = config[name];
    return value == null ? undefined : String(value);
  });
  const missing = REQUIRED.filter(([key]) => !String(config[key] ?? '').trim());
  if (missing.length) {
    throw new Error(
      `Missing required settings in aslikaata_be/.env:\n${missing
        .map(([key, why]) => `  - ${key}  (${why})`)
        .join('\n')}`,
    );
  }
  const key = String(config.ENCRYPTION_MASTER_KEY).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error('ENCRYPTION_MASTER_KEY in .env must be exactly 64 hex characters (32 bytes).');
  }
  if (String(config.NODE_ENV ?? '') === 'production') {
    const corsOrigins = String(config.CORS_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (!corsOrigins.length) {
      throw new Error('Production requires CORS_ALLOWED_ORIGINS with explicit HTTPS application origins; wildcard CORS is not allowed.');
    }
    for (const origin of corsOrigins) {
      let parsedOrigin: URL;
      try {
        parsedOrigin = new URL(origin);
      } catch {
        throw new Error('CORS_ALLOWED_ORIGINS must contain comma-separated exact origins without paths or wildcards.');
      }
      if (parsedOrigin.protocol !== 'https:' || parsedOrigin.origin !== origin || origin.includes('*')) {
        throw new Error('Production CORS origins must be exact HTTPS origins without paths or wildcards.');
      }
    }

    // The provider factory uses this exact value; accepting case variants here
    // could pass validation while the application still selects MockSmsService.
    const smsProvider = String(config.SMS_PROVIDER ?? '').trim();
    if (smsProvider !== 'fast2sms') {
      throw new Error('Production startup requires SMS_PROVIDER=fast2sms; mock OTP delivery is not allowed.');
    }
    const channel = String(config.FAST2SMS_CHANNEL ?? 'sms').trim().toLowerCase();
    if (channel === 'whatsapp') {
      const hasApiKey = Boolean(String(config.FAST2SMS_WA_API_KEY ?? '').trim() || String(config.FAST2SMS_API_KEY ?? '').trim());
      const hasPhoneNumberId = Boolean(String(config.FAST2SMS_WA_PHONE_NUMBER_ID ?? '').trim());
      const hasOtpTemplate = Boolean(String(config.FAST2SMS_WA_OTP_TEMPLATE_ID ?? '').trim());
      if (!hasApiKey || !hasPhoneNumberId || !hasOtpTemplate) {
        throw new Error('Production WhatsApp OTP requires an API key, FAST2SMS_WA_PHONE_NUMBER_ID and FAST2SMS_WA_OTP_TEMPLATE_ID.');
      }
      if (String(config.FAST2SMS_WA_SIGNUP_OTP_ENABLED ?? 'false') === 'true' && !String(config.FAST2SMS_WA_SIGNUP_OTP_TEMPLATE_ID ?? '').trim()) {
        throw new Error('Production WhatsApp signup OTP requires FAST2SMS_WA_SIGNUP_OTP_TEMPLATE_ID when FAST2SMS_WA_SIGNUP_OTP_ENABLED=true.');
      }
      if (String(config.FAST2SMS_WA_FALLBACK_TO_SMS ?? 'false') === 'true' && !String(config.FAST2SMS_API_KEY ?? '').trim()) {
        throw new Error('Production WhatsApp SMS fallback requires FAST2SMS_API_KEY.');
      }
    } else if (channel === 'sms') {
      if (!String(config.FAST2SMS_API_KEY ?? '').trim()) {
        throw new Error('Production SMS OTP requires FAST2SMS_API_KEY.');
      }
    } else {
      throw new Error('Production FAST2SMS_CHANNEL must be sms or whatsapp.');
    }
  }
  if (String(config.E2E_BROWSER_TESTS ?? '') === 'true') {
    const uri = String(config.MONGODB_URI ?? '').trim();
    const localReplicaSet = /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/([A-Za-z0-9_-]+)\?(.+)$/.exec(uri);
    const database = localReplicaSet?.[1] ?? '';
    const query = new URLSearchParams(localReplicaSet?.[2] ?? '');
    const falseFlag = (name: string) => !['true', '1', 'yes'].includes(String(config[name] ?? '').toLowerCase());
    if (String(config.NODE_ENV) !== 'test' || String(config.E2E_ISOLATION_CONFIRMED) !== 'true') throw new Error('E2E startup refused: NODE_ENV=test and E2E_ISOLATION_CONFIRMED=true are required.');
    if (!localReplicaSet || !database.endsWith('_e2e') || !query.get('replicaSet')) throw new Error('E2E startup refused: MONGODB_URI must target a local *_e2e database with an explicit replicaSet. Atlas/SRV and remote hosts are forbidden.');
    if (String(config.E2E_DATABASE_NAME) !== database) throw new Error('E2E startup refused: E2E_DATABASE_NAME must match the database in MONGODB_URI.');
    if (String(config.SMS_PROVIDER) !== 'mock' || !falseFlag('FAST2SMS_WA_NOTIFICATIONS_ENABLED') || !falseFlag('FAST2SMS_WA_WEBHOOK_ENABLED')) throw new Error('E2E startup refused: external SMS/WhatsApp providers must be disabled.');
    if (!falseFlag('ENABLE_VERIFIED_DISPATCH_ASSIGNMENT') || !falseFlag('ENABLE_VERIFIED_DISPATCH_UNASSIGN') || !falseFlag('ENABLE_VERIFIED_DISPATCH_REASSIGNMENT')) throw new Error('E2E startup refused: unsafe dispatch capabilities must remain disabled.');
    if (!falseFlag('SEED_DEMO_DATA')) throw new Error('E2E startup refused: SEED_DEMO_DATA must be false.');
  }
  return config;
}
