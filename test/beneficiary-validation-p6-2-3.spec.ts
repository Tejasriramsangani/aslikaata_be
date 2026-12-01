import { describe, expect, it, vi } from 'vitest';
import { RazorpayXPayoutProvider } from '../src/modules/payment-authorization/razorpayx-payout.provider.js';
import { approvedNamePolicy, assertCurrentVerification, bindVerification, recipientNameDecision } from '../src/modules/beneficiaries/beneficiary-verification.js';
import { compareAssignedEmployeeDestination } from '../src/modules/payment-authorization/recipient-safety.service.js';

const reply = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
const request = { method: 'UPI' as const, registration: { recipientReference: 'fa_example', contactReference: 'cont_example' },
  encryptedDestination: 'encrypted', keyVersion: 1 };
const response = (method: 'UPI' | 'BANK_TRANSFER', status: string, accountStatus: string | null = null,
  name: string | null = null) => ({ id: 'fav_example', entity: 'fund_account.validation',
    fund_account: { id: 'fa_example', contact_id: 'cont_example',
      account_type: method === 'UPI' ? 'vpa' : 'bank_account',
      ...(method === 'UPI' ? { vpa: { address: 'recipient@okbank' } }
        : { bank_account: { ifsc: 'HDFC0000123', account_number: '123456789012' } }) },
    status, results: { account_status: accountStatus, registered_name: name } });
const provider = (transport: (url: string, init: RequestInit) => Promise<Response>,
  overrides: Record<string, unknown> = {}) => new RazorpayXPayoutProvider({
  environment: 'PRODUCTION', keyId: 'rzp_live_example', keySecret: 'secret',
  fundingAccountNumber: '7878780080316316', bankMode: 'IMPS', timeoutMs: 2000,
  maxBalanceAgeMs: 300_000, validationEntitled: true, decrypt: () => 'recipient@okbank',
  bankValidationChargeApproved: true,
  transport, ...overrides });

describe('P6.2.3 documented provider validation with isolated HTTP transport', () => {
  it('stays unavailable without explicit Lite entitlement or in sandbox', async () => {
    const transport = vi.fn(async () => reply(response('UPI', 'completed', 'active', 'Recipient')));
    const denied = provider(transport, { validationEntitled: false });
    expect(denied.upiVerification.supported).toBe(false);
    await expect(denied.upiVerification.execute(request)).rejects.toThrow('NOT_ENTITLED');
    const sandbox = provider(transport, { environment: 'SANDBOX', keyId: 'rzp_test_example' });
    expect(sandbox.upiVerification.supported).toBe(false);
    await expect(sandbox.upiVerification.execute(request)).rejects.toThrow('NOT_ENTITLED');
    expect(transport).not.toHaveBeenCalled();
  });
  it('constructs a VPA validation without a transfer amount', async () => {
    const transport = vi.fn(async () => reply(response('UPI', 'completed', 'active', 'Recipient')));
    const result = await provider(transport).upiVerification.execute(request);
    expect(result).toMatchObject({ state: 'ACTIVE', reference: 'fav_example', registeredName: 'Recipient' });
    expect(transport.mock.calls[0][0]).toBe('https://api.razorpay.com/v1/fund_accounts/validations');
    expect(JSON.parse(transport.mock.calls[0][1].body as string)).toEqual({
      account_number: '7878780080316316', fund_account: { id: 'fa_example' } });
  });
  it('constructs the documented ₹1 bank validation only when entitled', async () => {
    const transport = vi.fn(async () => reply(response('BANK_TRANSFER', 'completed', 'active', 'Recipient')));
    const result = await provider(transport, { decrypt: () => 'HDFC0000123:123456789012' })
      .bankVerification.execute({ ...request, method: 'BANK_TRANSFER' });
    expect(result.state).toBe('ACTIVE');
    expect(JSON.parse(transport.mock.calls[0][1].body as string)).toEqual({
      account_number: '7878780080316316', fund_account: { id: 'fa_example' }, amount: 100, currency: 'INR' });
  });
  it.each(['created', 'failed', 'completed', 'new'])('maps provider status %s without assuming validity', async status => {
    const account = status === 'completed' ? 'invalid' : null;
    const value = await provider(async () => reply(response('UPI', status, account)))
      .upiVerification.execute(request);
    expect(value.state).toBe(status === 'created' ? 'PENDING' : status === 'failed' ? 'FAILED'
      : status === 'completed' ? 'INACTIVE' : 'UNKNOWN');
  });
  it('requires a matched fund account, contact and exact destination', async () => {
    const mismatch = response('UPI', 'completed', 'active', 'Recipient');
    mismatch.fund_account.contact_id = 'cont_other';
    await expect(provider(async () => reply(mismatch)).upiVerification.execute(request)).rejects.toThrow('MISMATCH');
    await expect(provider(async () => reply(response('UPI', 'completed', 'active')),
      { decrypt: () => 'other@okbank' }).upiVerification.execute(request)).rejects.toThrow('MISMATCH');
  });
  it('rejects invalid UPI and bank destination locally', async () => {
    const transport = vi.fn(async () => reply(response('UPI', 'completed', 'active')));
    await expect(provider(transport, { decrypt: () => 'not-an-id' }).upiVerification.execute(request))
      .rejects.toThrow('INPUT_INVALID');
    await expect(provider(transport, { decrypt: () => 'BAD:12' }).bankVerification.execute({
      ...request, method: 'BANK_TRANSFER' })).rejects.toThrow('INPUT_INVALID');
    expect(transport).not.toHaveBeenCalled();
  });
  it('does not repeat a POST during status enquiry and rejects a changed validation id', async () => {
    const transport = vi.fn(async () => reply(response('UPI', 'completed', 'active', 'Recipient')));
    const result = await provider(transport).enquireValidation('fav_example', request);
    expect(result.state).toBe('ACTIVE');
    expect(transport.mock.calls[0][1].method).toBe('GET');
    expect(transport.mock.calls[0][0]).toContain('/validations/fav_example');
    await expect(provider(transport).enquireValidation('fav_other', request)).rejects.toThrow('MISMATCH');
  });
  it('treats provider timeout as unknown rather than verified', async () => {
    await expect(provider(async () => { throw new Error('timeout'); }).upiVerification.execute(request))
      .rejects.toThrow('NETWORK_UNKNOWN');
  });
});

describe('P6.2.3 recipient evidence policy', () => {
  const policy = { version: 'v1', mode: 'EXACT' as const, validityMs: 86_400_000 };
  const evidence = { providerId: 'RAZORPAYX', environment: 'PRODUCTION' as const,
    reference: 'fav_example', recipientReference: 'fa_example', state: 'ACTIVE' as const,
    registeredName: 'A. Customer', observedAt: new Date(Date.now() - 3_600_000) };
  it('normalizes case, punctuation and whitespace without fuzzy matching', () => {
    expect(recipientNameDecision('A. CUSTOMER', 'a customer')).toBe('EXACT_MATCH');
    expect(recipientNameDecision('Another Person', 'A Customer')).toBe('MISMATCH');
    expect(recipientNameDecision(undefined, 'A Customer')).toBe('UNAVAILABLE');
  });
  it('requires an explicit versioned policy and expiry duration', () => {
    expect(() => approvedNamePolicy({})).toThrow();
    expect(approvedNamePolicy({ BENEFICIARY_NAME_POLICY_VERSION: 'v1',
      BENEFICIARY_NAME_POLICY_MODE: 'EXACT', BENEFICIARY_VERIFICATION_VALIDITY_DAYS: '30' }))
      .toEqual({ version: 'v1', mode: 'EXACT', validityMs: 30 * 86_400_000 });
  });
  it('binds active evidence to exact version and fingerprint, with expiry', () => {
    const bound = bindVerification({ beneficiaryId: 'beneficiary', beneficiaryVersion: 2,
      destinationFingerprint: 'fingerprint', method: 'UPI', recipientReference: 'fa_example', customerApprovedName: 'A Customer',
      evidence, policy });
    expect(bound).toMatchObject({ beneficiaryVersion: 2, destinationFingerprint: 'fingerprint',
      nameDecision: 'EXACT_MATCH', namePolicyVersion: 'v1' });
    const row = { id: 'beneficiary', version: 2, fingerprint: 'fingerprint', verificationStatus: 'VERIFIED',
      verificationVersion: 2, verificationFingerprint: 'fingerprint', verificationReference: 'fav_example',
      verificationSource: 'RAZORPAYX', verificationEnvironment: 'PRODUCTION',
      verificationRecipientReference: 'fa_example', verificationMethod: 'UPI', verificationNameDecision: 'EXACT_MATCH',
      verificationNamePolicyVersion: 'v1', verificationExpiresAt: bound.expiresAt,
      active: true, blocked: false, approvalStatus: 'APPROVED' };
    const context = { providerId: 'RAZORPAYX', environment: 'PRODUCTION', namePolicyVersion: 'v1',
      method: 'UPI', recipientReference: 'fa_example', now: new Date(evidence.observedAt.getTime() + 43_200_000) };
    expect(() => assertCurrentVerification(row, context)).not.toThrow();
    expect(() => assertCurrentVerification({ ...row, version: 3 }, context)).toThrow();
    expect(() => assertCurrentVerification({ ...row, fingerprint: 'changed' }, context)).toThrow();
    expect(() => assertCurrentVerification({ ...row, blocked: true }, context)).toThrow();
    expect(() => assertCurrentVerification(row, { ...context, now: new Date(evidence.observedAt.getTime() + 86_400_001) })).toThrow();
  });
  it('accepts a name variation only when a versioned human review is persisted', () => {
    const base = { id: 'b-1', version: 1, fingerprint: 'fp', verificationStatus: 'VERIFIED',
      verificationVersion: 1, verificationFingerprint: 'fp', verificationReference: 'reference-1',
      verificationSource: 'VERIFIER', verificationEnvironment: 'PRODUCTION', verificationMethod: 'UPI',
      verificationNameDecision: 'APPROVED_VARIATION', verificationNamePolicyVersion: 'human-v1',
      verificationExpiresAt: new Date(Date.now() + 60_000), active: true, blocked: false, approvalStatus: 'APPROVED' };
    const context = { providerId: 'VERIFIER', environment: 'PRODUCTION', method: 'UPI', namePolicyVersion: 'human-v1' };
    expect(() => assertCurrentVerification(base, context)).toThrow();
    expect(() => assertCurrentVerification({ ...base, verificationNameReviewedBy: 'reviewer-1',
      verificationNameReviewedAt: new Date(), verificationNameReviewReason: 'Approved documented legal name variation' }, context))
      .not.toThrow();
  });
  it('binds no-registration evidence to its independent provider, environment, method and exact beneficiary version', () => {
    const observedAt = new Date(Date.now() - 1_000);
    const independentEvidence = { providerId: 'BANK_VERIFY_CO', environment: 'PRODUCTION' as const,
      reference: 'verification-123', state: 'ACTIVE' as const, registeredName: 'A Customer', observedAt };
    const bound = bindVerification({ beneficiaryId: 'b-1', beneficiaryVersion: 4,
      destinationFingerprint: 'dest-fingerprint-4', method: 'UPI', customerApprovedName: 'A Customer',
      evidence: independentEvidence, policy });
    expect(bound).toMatchObject({ providerId: 'BANK_VERIFY_CO', environment: 'PRODUCTION',
      method: 'UPI', beneficiaryVersion: 4, destinationFingerprint: 'dest-fingerprint-4' });
    expect(bound.recipientReference).toBeUndefined();
    const boundRow = { id: 'b-1', version: bound.beneficiaryVersion, fingerprint: bound.destinationFingerprint,
      method: 'UPI', verificationMethod: bound.method, verificationStatus: 'VERIFIED',
      verificationVersion: bound.beneficiaryVersion, verificationFingerprint: bound.destinationFingerprint,
      verificationReference: bound.providerReference, verificationSource: bound.providerId,
      verificationEnvironment: bound.environment, verificationRecipientReference: null,
      verificationNameDecision: bound.nameDecision, verificationNamePolicyVersion: bound.namePolicyVersion,
      verificationExpiresAt: bound.expiresAt, active: true, blocked: false, approvalStatus: 'APPROVED' };
    const context = { providerId: 'BANK_VERIFY_CO', environment: 'PRODUCTION', method: 'UPI',
      namePolicyVersion: policy.version, now: observedAt };
    expect(() => assertCurrentVerification(boundRow, context)).not.toThrow();
    expect(() => assertCurrentVerification(boundRow, { ...context, providerId: 'PAYOUT_PROVIDER' })).toThrow();
    expect(() => assertCurrentVerification(boundRow, { ...context, environment: 'SANDBOX' })).toThrow();
    expect(() => assertCurrentVerification(boundRow, { ...context, method: 'BANK_TRANSFER' })).toThrow();
  });
  it('requires exact name evidence; completed inactive accounts cannot bind', () => {
    expect(() => bindVerification({ beneficiaryId: 'b', beneficiaryVersion: 1,
      destinationFingerprint: 'fp', method: 'UPI', recipientReference: 'fa_example', customerApprovedName: 'Other',
      evidence, policy })).toThrow('review');
    expect(() => bindVerification({ beneficiaryId: 'b', beneficiaryVersion: 1,
      destinationFingerprint: 'fp', method: 'UPI', recipientReference: 'fa_example', customerApprovedName: 'A Customer',
      evidence: { ...evidence, state: 'INACTIVE' }, policy })).toThrow();
  });
  it('blocks known employee UPI and bank fingerprints, and missing identity data', () => {
    const identity = [{ method: 'UPI' as const, fingerprint: 'same', active: true,
      approvedBy: 'admin', approvedAt: new Date() }];
    expect(compareAssignedEmployeeDestination('same', identity, 'ASSIGNED_KNOWN_DESTINATIONS_V1'))
      .toBe('SELF_PAYMENT_CONFLICT');
    expect(compareAssignedEmployeeDestination('different', identity, 'ASSIGNED_KNOWN_DESTINATIONS_V1'))
      .toBe('PASSED');
    expect(compareAssignedEmployeeDestination('different', [], 'ASSIGNED_KNOWN_DESTINATIONS_V1'))
      .toBe('INSUFFICIENT_EVIDENCE');
    expect(compareAssignedEmployeeDestination('different', identity, undefined))
      .toBe('INSUFFICIENT_EVIDENCE');
  });
});
