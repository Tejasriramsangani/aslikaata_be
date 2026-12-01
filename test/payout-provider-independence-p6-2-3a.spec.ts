import { describe, expect, it } from 'vitest';
import { readPayoutRuntimeConfig, assertPayoutRuntimeReady } from '../src/modules/payment-authorization/payout-runtime.config.js';
import { disabledBeneficiaryVerificationProvider, disabledFundingConnectivityProvider,
  disabledPayoutProvider, disabledPayoutStatementReconciliationProvider,
  type BeneficiaryVerificationProvider, type FundingConnectivityProvider,
  type PayoutStatementReconciliationProvider, type PayoutProvider } from '../src/modules/payment-authorization/payout-execution.js';

describe('P6.2.3A independent payment provider bindings', () => {
  it('keeps RazorpayX optional and defaults payout, verification, funding and reconciliation to disabled', () => {
    expect(disabledPayoutProvider.id).toBe('DISABLED');
    expect(disabledBeneficiaryVerificationProvider.id).toBe('DISABLED');
    expect(disabledFundingConnectivityProvider.id).toBe('DISABLED');
    expect(disabledPayoutStatementReconciliationProvider.id).toBe('DISABLED');
  });

  it('composes different payout, verification, funding and statement providers', () => {
    const payout: PayoutProvider = { ...disabledPayoutProvider, id: 'PAYOUT_CO', environment: 'SANDBOX',
      configurationReady: true, idempotentSubmission: true,
      capabilities: { ...disabledPayoutProvider.capabilities, upiPayouts: true, idempotency: true } };
    const verification: BeneficiaryVerificationProvider = { ...disabledBeneficiaryVerificationProvider,
      id: 'VERIFY_CO', environment: 'PRODUCTION', configurationReady: true,
      verificationCapabilities: { upiVerification: true, bankAccountVerification: true,
        recipientNameEvidence: true, beneficiaryRegistration: false } };
    const funding: FundingConnectivityProvider = { id: 'BANK_CONNECTIVITY_CO', environment: 'SANDBOX',
      configurationReady: true, sourceId: 'company-operating-fund', compatiblePayoutProviderIds: ['PAYOUT_CO'],
      balanceEnquiry: { supported: true, execute: async () => 100_000 } };
    const statement: PayoutStatementReconciliationProvider = { id: 'BANK_STATEMENT_CO', environment: 'PRODUCTION',
      configurationReady: true, reconcilesProviderIds: ['PAYOUT_CO'],
      statementReconciliation: { supported: true, execute: async () => ({ outcome: 'PROCESSING', observedAt: new Date() }) } };
    expect(new Set([payout.id, verification.id, funding.id, statement.id]).size).toBe(4);
    expect(funding.compatiblePayoutProviderIds).toContain(payout.id);
    expect(statement.reconcilesProviderIds).toContain(payout.id);
    expect(verification.verificationCapabilities.beneficiaryRegistration).toBe(false);
  });

  it('allows a verification provider to require its own registration independently', () => {
    const verification: BeneficiaryVerificationProvider = { ...disabledBeneficiaryVerificationProvider,
      id: 'VERIFY_WITH_RECIPIENT_SETUP', environment: 'PRODUCTION', configurationReady: true,
      requiresBeneficiaryRegistration: true,
      verificationCapabilities: { upiVerification: true, bankAccountVerification: true,
        recipientNameEvidence: true, beneficiaryRegistration: true },
      beneficiaryRegistration: { supported: true, execute: async input => ({ providerId: 'VERIFY_WITH_RECIPIENT_SETUP',
        environment: 'PRODUCTION', beneficiaryId: input.beneficiaryId,
        beneficiaryVersion: input.beneficiaryVersion, recipientReference: 'verification-recipient-ref' }) } };
    expect(verification.beneficiaryRegistration.supported).toBe(true);
    expect(verification.id).not.toBe('RAZORPAYX');
  });

  it('fails closed when payout idempotency capability is absent and never enables production execution', () => {
    const config = readPayoutRuntimeConfig({ NODE_ENV: 'test', PAYOUT_EXECUTION_ENABLED: 'true',
      PAYOUT_PROVIDER_ID: 'PAYOUT_CO', PAYOUT_PROVIDER_ENVIRONMENT: 'SANDBOX',
      PAYOUT_FUNDING_SOURCE_ID: 'company-fund', PAYOUT_CREDENTIAL_REFERENCE: 'secret-reference',
      PAYOUT_WEBHOOK_SECRET_REFERENCE: 'webhook-reference', PAYOUT_EMERGENCY_SUSPENDED: 'false' });
    const noIdempotency: PayoutProvider = { ...disabledPayoutProvider, id: 'PAYOUT_CO', environment: 'SANDBOX',
      configurationReady: true, idempotentSubmission: false,
      capabilities: { ...disabledPayoutProvider.capabilities, upiPayouts: true, idempotency: false } };
    expect(() => assertPayoutRuntimeReady(config, noIdempotency, true)).toThrow('unsupported');
    const production = readPayoutRuntimeConfig({ NODE_ENV: 'production', PAYOUT_EXECUTION_ENABLED: 'true',
      PAYOUT_PROVIDER_ID: 'PAYOUT_CO', PAYOUT_PROVIDER_ENVIRONMENT: 'PRODUCTION' });
    expect(production.enabled).toBe(false);
  });
});
