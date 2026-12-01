import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BeneficiaryValidationService } from '../src/modules/payment-authorization/beneficiary-validation.service.js';

const customerId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const beneficiaryId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
function harness() {
  const row = { _id: beneficiaryId, customerId, version: 2, method: 'UPI' as const,
    active: true, blocked: false, approvalStatus: 'APPROVED', encryptedDestination: 'encrypted',
    keyVersion: 1, fingerprint: 'fingerprint-v2', maskedDestination: 'te***@bank',
    displayName: 'Test Customer', verificationStatus: 'PENDING', verificationRequestToken: null as string | null,
    verificationRequestState: null as string | null, verificationRequestedAt: null as Date | null,
    verificationVersion: null as number | null, verificationFingerprint: null as string | null,
    verificationFundAccountId: null as string | null, verificationRecipientReference: null as string | null,
    verificationMethod: null as string | null, verificationEnvironment: null as string | null,
    verificationReference: null as string | null, verificationSource: 'NOT_CONFIGURED',
    verificationNameDecision: null as string | null, verificationNamePolicyVersion: null as string | null,
    verifiedAt: null as Date | null, verificationExpiresAt: null as Date | null,
    verificationFailureReason: null as string | null, save: vi.fn(async () => undefined) };
  const link = { recipientReference: 'fa_example', contactReference: 'cont_example',
    fundAccountId: 'fa_example', contactId: 'cont_example',
    destinationFingerprint: 'fingerprint-v2', maskedDestination: 'te***@bank' };
  const session = {};
  const transactions = { runInTransaction: vi.fn(async (fn: (session: object) => Promise<unknown>) => fn(session)) };
  const beneficiaries = { findById: vi.fn(() => ({ select: () => ({ session: async () => row }) })),
    updateOne: vi.fn(async (_filter: unknown, update: { $set: Record<string, unknown> }) => {
      Object.assign(row, update.$set);
      return { modifiedCount: 1 };
    }) };
  const users = { findById: vi.fn(() => ({ session: async () => ({ status: 'ACTIVE' }) })) };
  const links = { findOne: vi.fn(() => ({ select: () => ({ session: async () => link }) })) };
  const events = { create: vi.fn(async () => [{}]) };
  const result = { providerId: 'INDEPENDENT_VERIFIER', environment: 'PRODUCTION' as const,
    reference: 'fav_example', recipientReference: 'fa_example', state: 'ACTIVE' as const,
    registeredName: 'Test Customer', observedAt: new Date() };
  const execute = vi.fn(async () => result);
  const provider = { id: 'INDEPENDENT_VERIFIER', environment: 'PRODUCTION' as const,
    configurationReady: true, requiresBeneficiaryRegistration: true,
    verificationCapabilities: { upiVerification: true, bankAccountVerification: true,
      recipientNameEvidence: true, beneficiaryRegistration: true },
    beneficiaryRegistration: { supported: true, execute: vi.fn(async () => ({ providerId: 'INDEPENDENT_VERIFIER' })) },
    upiVerification: { supported: true, execute }, bankVerification: { supported: true, execute },
    validationEnquiry: { supported: true, execute: vi.fn(async () => result) } };
  const registrations = { registerForVerification: vi.fn(async () => ({ recipientReference: 'fa_example' })) };
  const service = new BeneficiaryValidationService(beneficiaries as never, events as never, links as never,
    users as never, transactions as never, provider, registrations as never);
  return { row, link, beneficiaries, users, links, events, execute, provider, service, transactions, result, registrations };
}

describe('P6.2.3 versioned verification persistence with isolated model mocks', () => {
  beforeEach(() => {
    vi.stubEnv('BENEFICIARY_PROVIDER_VALIDATION_ENABLED', 'true');
    vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ID', 'INDEPENDENT_VERIFIER');
    vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT', 'PRODUCTION');
    vi.stubEnv('BENEFICIARY_NAME_POLICY_VERSION', 'v1');
    vi.stubEnv('BENEFICIARY_NAME_POLICY_MODE', 'EXACT');
    vi.stubEnv('BENEFICIARY_VERIFICATION_VALIDITY_DAYS', '30');
    vi.stubEnv('BENEFICIARY_KEY_VERSION', '1');
    vi.stubEnv('ENCRYPTION_MASTER_KEY', '1'.repeat(64));
    vi.stubEnv('BENEFICIARY_FINGERPRINT_KEY', '2'.repeat(64));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('claims once, calls provider outside the claim transaction and stores exact-version evidence', async () => {
    const h = harness();
    const answer = await h.service.request(customerId, beneficiaryId);
    expect(answer).toMatchObject({ verificationStatus: 'VERIFIED', verificationState: 'ACTIVE',
      nameDecision: 'EXACT_MATCH', reference: 'fav_example' });
    expect(h.row.verificationVersion).toBe(2);
    expect(h.row.verificationFingerprint).toBe('fingerprint-v2');
    expect(h.row.verificationExpiresAt).toBeInstanceOf(Date);
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.registrations.registerForVerification).toHaveBeenCalledWith(beneficiaryId);
    expect(h.events.create).toHaveBeenCalledTimes(2);
  });
  it('uses a separately configured verifier without requiring payout provider registration', async () => {
    const h = harness();
    Object.assign(h.provider, { requiresBeneficiaryRegistration: false });
    Object.assign(h.result, { recipientReference: undefined });
    const answer = await h.service.request(customerId, beneficiaryId);
    expect(answer.verificationStatus).toBe('VERIFIED');
    expect(h.links.findOne).not.toHaveBeenCalled();
    expect(h.registrations.registerForVerification).not.toHaveBeenCalled();
    expect(h.row.verificationSource).toBe('INDEPENDENT_VERIFIER');
    expect(h.row.verificationRecipientReference).toBeNull();
  });
  it('rejects a stale provider result after a destination version changes', async () => {
    const h = harness();
    h.execute.mockImplementation(async () => { h.row.version = 3; return h.result; });
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('Stale');
    expect(h.row.verificationStatus).toBe('PENDING');
  });
  it('marks an uncertain request UNKNOWN without automatic chargeable retry', async () => {
    const h = harness();
    h.execute.mockRejectedValue(new Error('network timeout'));
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('unknown');
    expect(h.row.verificationRequestState).toBe('UNKNOWN');
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('already exists');
    expect(h.execute).toHaveBeenCalledTimes(1);
  });
  it('fails closed without provider entitlement or approved policy before persistence', async () => {
    const h = harness();
    vi.stubEnv('BENEFICIARY_PROVIDER_VALIDATION_ENABLED', 'false');
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('unavailable');
    expect(h.beneficiaries.updateOne).not.toHaveBeenCalled();
    vi.stubEnv('BENEFICIARY_PROVIDER_VALIDATION_ENABLED', 'true');
    vi.stubEnv('BENEFICIARY_NAME_POLICY_VERSION', '');
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('policy');
    expect(h.execute).not.toHaveBeenCalled();
  });
  it('fails closed when the selected verification provider lacks the requested method capability', async () => {
    const h = harness();
    Object.assign(h.provider.verificationCapabilities, { upiVerification: false });
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('unavailable');
    expect(h.beneficiaries.updateOne).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();
  });
  it('rejects cross-customer and blocked destinations', async () => {
    const h = harness();
    await expect(h.service.request('cccccccccccccccccccccccc', beneficiaryId)).rejects.toThrow('unavailable');
    h.row.blocked = true;
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('review');
    expect(h.execute).not.toHaveBeenCalled();
  });
  it('rejects a stale provider mapping without a matching fingerprint', async () => {
    const h = harness();
    h.link.destinationFingerprint = 'old';
    await expect(h.service.request(customerId, beneficiaryId)).rejects.toThrow('mapping');
    expect(h.execute).not.toHaveBeenCalled();
  });
  it('enquires by the saved reference without extending existing verification expiry', async () => {
    const h = harness();
    await h.service.request(customerId, beneficiaryId);
    const expiresAt = h.row.verificationExpiresAt;
    const answer = await h.service.enquire(customerId, beneficiaryId);
    expect(answer.verificationStatus).toBe('VERIFIED');
    expect(h.row.verificationExpiresAt).toBe(expiresAt);
    expect(h.events.create).toHaveBeenCalledTimes(2);
    expect(h.provider.validationEnquiry.execute).toHaveBeenCalledWith(expect.objectContaining({
      reference: 'fav_example' }));
  });
});
