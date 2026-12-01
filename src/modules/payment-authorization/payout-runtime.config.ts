import { ServiceUnavailableException } from '@nestjs/common';
import type { PayoutProvider } from './payout-execution.js';

/** P6.2.2A has no approved production adapter. Runtime execution is test-only. */
export interface PayoutRuntimeConfig {
  enabled: boolean;
  providerId: string;
  environment: 'SANDBOX';
  credentialReference: string;
  webhookSecretReference: string;
  fundingSourceId: string;
  fundingConnectivityProviderId: string;
  fundingConnectivityEnvironment: 'SANDBOX' | '';
  timeoutMs: number;
  batchLimit: number;
  leaseMs: number;
  enquiryDelayMs: number;
  suspended: boolean;
}

function boundedInteger(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new ServiceUnavailableException('Payout runtime configuration is invalid.');
  return value;
}

export function readPayoutRuntimeConfig(env: NodeJS.ProcessEnv = process.env): PayoutRuntimeConfig {
  // Only an explicitly enabled SANDBOX runtime may execute. Production is not
  // eligible in this phase, regardless of environment flags.
  const requestedExecution = env.NODE_ENV !== 'production' && env.PAYOUT_EXECUTION_ENABLED === 'true';
  if (requestedExecution && env.PAYOUT_PROVIDER_ENVIRONMENT !== 'SANDBOX') {
    throw new ServiceUnavailableException('An isolated sandbox payout provider is required.');
  }
  const enabled = requestedExecution && env.PAYOUT_PROVIDER_ENVIRONMENT === 'SANDBOX';
  const providerId = env.PAYOUT_PROVIDER_ID?.trim() || '';
  const environment = env.PAYOUT_PROVIDER_ENVIRONMENT;
  const fundingConnectivityProviderId = env.PAYOUT_FUNDING_CONNECTIVITY_PROVIDER_ID?.trim() || '';
  const fundingConnectivityEnvironment = env.PAYOUT_FUNDING_CONNECTIVITY_ENVIRONMENT === 'SANDBOX' ? 'SANDBOX' : '';
  if (enabled && (!providerId || providerId === 'DISABLED' || environment !== 'SANDBOX')) {
    throw new ServiceUnavailableException('An isolated sandbox payout provider is required.');
  }
  if (enabled && fundingConnectivityProviderId && !fundingConnectivityEnvironment) {
    throw new ServiceUnavailableException('An isolated sandbox funding provider is required.');
  }
  return {
    enabled, providerId, environment: 'SANDBOX',
    credentialReference: env.PAYOUT_CREDENTIAL_REFERENCE?.trim() || '',
    webhookSecretReference: env.PAYOUT_WEBHOOK_SECRET_REFERENCE?.trim() || '',
    fundingSourceId: env.PAYOUT_FUNDING_SOURCE_ID?.trim() || env.PAYOUT_FUNDING_ACCOUNT_ID?.trim() || '',
    fundingConnectivityProviderId, fundingConnectivityEnvironment,
    timeoutMs: boundedInteger(env.PAYOUT_REQUEST_TIMEOUT_MS, 15_000, 1_000, 60_000),
    batchLimit: boundedInteger(env.PAYOUT_WORKER_BATCH_LIMIT, 10, 1, 100),
    leaseMs: boundedInteger(env.PAYOUT_CLAIM_LEASE_MS, 60_000, 5_000, 300_000),
    enquiryDelayMs: boundedInteger(env.PAYOUT_ENQUIRY_DELAY_MS, 30_000, 1_000, 3_600_000),
    suspended: env.PAYOUT_EMERGENCY_SUSPENDED !== 'false',
  };
}

export function assertPayoutRuntimeReady(config: PayoutRuntimeConfig, provider: PayoutProvider, forSubmission: boolean): void {
  if (!config.enabled || provider.id !== config.providerId || provider.environment !== 'SANDBOX'
    || !provider.configurationReady || !config.fundingSourceId
    || !config.credentialReference) {
    throw new ServiceUnavailableException('Payout provider configuration is unavailable.');
  }
  if (forSubmission && (config.suspended || !provider.payoutCreation.supported
    || !provider.capabilities.idempotency || !provider.idempotentSubmission
    || !provider.capabilities.statusEnquiry || !provider.statusEnquiry.supported)) {
    throw new ServiceUnavailableException('Payout submissions are suspended or unsupported.');
  }
}
