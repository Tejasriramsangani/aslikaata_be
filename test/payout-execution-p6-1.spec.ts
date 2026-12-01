import { describe, expect, it, vi } from 'vitest';
import { disabledPayoutProvider, disabledPayoutEvidenceVerifier, assertDispatchEligibility, assertPayoutTransition, assertPayoutEvidence } from '../src/modules/payment-authorization/payout-execution.js';
import { PayoutClaimService } from '../src/modules/payment-authorization/payout-claim.service.js';

describe('P6.1 fail-closed payout foundation', () => {
  it('does not verify, pay, enquire or fabricate funding', async () => {
    expect(disabledPayoutProvider.payoutCreation.supported).toBe(false);
    await expect(disabledPayoutProvider.payoutCreation.execute({ instructionId: 'i', idempotencyKey: 'k', amountPaise: 100, currency: 'INR', encryptedDestinationSnapshot: 'cipher' })).rejects.toThrow('PAYOUT_PROVIDER_DISABLED');
    await expect(disabledPayoutProvider.fundingEnquiry.execute()).rejects.toThrow('PAYOUT_PROVIDER_DISABLED');
    await expect(disabledPayoutProvider.upiVerification.execute('masked')).rejects.toThrow('PAYOUT_PROVIDER_DISABLED');
  });

  it('rejects historical instructions and missing authorization evidence', () => {
    const eligible = { state: 'DISPATCH_ELIGIBLE' as const, dispatchEligible: true, authorizationCommitted: true,
      reservationCommitted: true, amountPaise: 100, authorizedAmountPaise: 100, reservationAmountPaise: 100,
      currency: 'INR', beneficiaryVerified: true, customerApproved: true, locationMatches: true,
      conflicts: false, providerApproved: true, fundingApproved: true, riskApproved: true };
    expect(() => assertDispatchEligibility(eligible)).not.toThrow();
    expect(() => assertDispatchEligibility({ ...eligible, state: 'COMMITTED_NOT_DISPATCHABLE' })).toThrow('PAYOUT_NOT_RELEASED');
    expect(() => assertDispatchEligibility({ ...eligible, beneficiaryVerified: false })).toThrow('PAYOUT_BENEFICIARY_UNVERIFIED');
    expect(() => assertDispatchEligibility({ ...eligible, reservationCommitted: false })).toThrow('PAYOUT_AUTHORIZATION_INVALID');
    expect(() => assertDispatchEligibility({ ...eligible, amountPaise: 101 })).toThrow('PAYOUT_AMOUNT_MISMATCH');
    expect(() => assertDispatchEligibility({ ...eligible, locationMatches: false })).toThrow('PAYOUT_EXECUTION_BLOCKED');
  });

  it('keeps ambiguous outcomes out of the retry path', () => {
    expect(() => assertPayoutTransition('UNKNOWN_OUTCOME', 'DISPATCH_ELIGIBLE')).toThrow('INVALID_PAYOUT_TRANSITION');
    expect(() => assertPayoutTransition('PROCESSING', 'SUCCESSFUL')).not.toThrow();
    expect(() => assertPayoutTransition('PROVIDER_ACCEPTED', 'DISPATCH_ELIGIBLE')).toThrow('INVALID_PAYOUT_TRANSITION');
  });

  it('rejects unauthenticated or mismatched provider confirmation evidence', async () => {
    const instruction = { id: 'i', amountPaise: 100, currency: 'INR', providerId: 'test', providerEnvironment: 'SANDBOX', fundingContextId: 'funding', method: 'UPI', operationId: 'op' };
    const event = { eventId: 'e', providerId: 'test', providerEnvironment: 'SANDBOX' as const, fundingContextId: 'funding', evidenceFingerprint: 'a'.repeat(64),
      source: 'WEBHOOK' as const, providerStatus: 'COMPLETED', providerPayoutReference: 'p', instructionId: 'i', operationId: 'op',
      authenticationMethod: 'test', paymentMethod: 'UPI' as const, occurredAt: new Date(), outcome: 'SUCCESSFUL' as const,
      amountPaise: 100, currency: 'INR' as const, evidenceReference: 'evidence' };
    expect(() => assertPayoutEvidence(event, instruction)).not.toThrow();
    await expect(disabledPayoutEvidenceVerifier.verify(event)).rejects.toThrow('Authenticated payout evidence provider is not configured');
    expect(() => assertPayoutEvidence({ ...event, amountPaise: 101 }, instruction)).toThrow('PAYOUT_EVIDENCE_INVALID');
  });

  it('does not claim while execution is disabled', async () => {
    const findOneAndUpdate = vi.fn();
    const service = new PayoutClaimService({ findOneAndUpdate } as never);
    const previous = process.env.PAYOUT_EXECUTION_ENABLED;
    delete process.env.PAYOUT_EXECUTION_ENABLED;
    try { expect(await service.claim('instruction', 'worker')).toBeNull(); expect(findOneAndUpdate).not.toHaveBeenCalled(); }
    finally { if (previous === undefined) delete process.env.PAYOUT_EXECUTION_ENABLED; else process.env.PAYOUT_EXECUTION_ENABLED = previous; }
  });

  it('rejects test provider claim configuration in production', async () => {
    const findOneAndUpdate = vi.fn();
    const service = new PayoutClaimService({ findOneAndUpdate } as never);
    const previous = { node: process.env.NODE_ENV, enabled: process.env.PAYOUT_EXECUTION_ENABLED,
      provider: process.env.PAYOUT_PROVIDER_ID, environment: process.env.PAYOUT_PROVIDER_ENVIRONMENT };
    process.env.NODE_ENV = 'production'; process.env.PAYOUT_EXECUTION_ENABLED = 'true'; process.env.PAYOUT_PROVIDER_ID = 'test-provider';
    try { expect(await service.claim('instruction', 'worker')).toBeNull(); expect(findOneAndUpdate).not.toHaveBeenCalled(); }
    finally {
      if (previous.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.node;
      if (previous.enabled === undefined) delete process.env.PAYOUT_EXECUTION_ENABLED; else process.env.PAYOUT_EXECUTION_ENABLED = previous.enabled;
      if (previous.provider === undefined) delete process.env.PAYOUT_PROVIDER_ID; else process.env.PAYOUT_PROVIDER_ID = previous.provider;
      if (previous.environment === undefined) delete process.env.PAYOUT_PROVIDER_ENVIRONMENT;
      else process.env.PAYOUT_PROVIDER_ENVIRONMENT = previous.environment;
    }
  });

  it('uses an atomic claim and does not recover after submission intent', async () => {
    const exec = vi.fn().mockResolvedValue({ id: 'instruction' });
    const findOneAndUpdate = vi.fn().mockReturnValue({ exec });
    const updateOne = vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue({ modifiedCount: 0 }) });
    const service = new PayoutClaimService({ findOneAndUpdate, updateOne } as never);
    const oldFlag = process.env.PAYOUT_EXECUTION_ENABLED;
    const oldProvider = process.env.PAYOUT_PROVIDER_ID;
    const oldEnvironment = process.env.PAYOUT_PROVIDER_ENVIRONMENT;
    process.env.PAYOUT_EXECUTION_ENABLED = 'true'; process.env.PAYOUT_PROVIDER_ID = 'FUTURE_APPROVED';
    process.env.PAYOUT_PROVIDER_ENVIRONMENT = 'SANDBOX';
    try {
      await service.claim('instruction', 'worker');
      expect(findOneAndUpdate.mock.calls[0][0]).toMatchObject({ state: 'DISPATCH_ELIGIBLE', dispatchEligible: true });
      expect(await service.recoverExpired('instruction')).toBe(false);
      expect(updateOne.mock.calls[0][0]).toMatchObject({ state: 'DISPATCH_CLAIMED', submissionIntentAt: null });
    } finally {
      if (oldFlag === undefined) delete process.env.PAYOUT_EXECUTION_ENABLED; else process.env.PAYOUT_EXECUTION_ENABLED = oldFlag;
      if (oldProvider === undefined) delete process.env.PAYOUT_PROVIDER_ID; else process.env.PAYOUT_PROVIDER_ID = oldProvider;
      if (oldEnvironment === undefined) delete process.env.PAYOUT_PROVIDER_ENVIRONMENT;
      else process.env.PAYOUT_PROVIDER_ENVIRONMENT = oldEnvironment;
    }
  });
});
