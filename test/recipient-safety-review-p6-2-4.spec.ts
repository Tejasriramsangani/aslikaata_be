import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecipientSafetyService } from '../src/modules/payment-authorization/recipient-safety.service.js';

function harness() {
  const row = {
    _id: '0123456789abcdef01234567', customerId: 'customer-1', method: 'UPI', displayName: 'Customer Name', maskedDestination: 'te***@bank',
    fingerprint: 'destination-fingerprint', active: true, blocked: false, approvalStatus: 'APPROVED', version: 2,
    verificationRequestState: 'REVIEW_REQUIRED', verificationStatus: 'PENDING', verificationNameDecision: 'MISMATCH',
    verificationProviderState: 'ACTIVE', verificationReference: 'verify-ref-1', verificationSource: 'VERIFIER_A',
    verificationEnvironment: 'SANDBOX', verificationObservedAt: new Date(), verificationRequestedAt: new Date(Date.now() - 1000),
    verificationVersion: 2, verificationFingerprint: 'destination-fingerprint', verificationMethod: 'UPI',
    verificationRegisteredNameEncrypted: 'encrypted-provider-name', verificationRegisteredNameKeyVersion: 1,
    verificationNamePolicyVersion: 'human-review-v1', verificationNameReviewedBy: null as string | null,
    verificationNameReviewedAt: null as Date | null, verificationNameReviewReason: null as string | null,
    verifiedAt: null as Date | null, verificationExpiresAt: null as Date | null,
    save: vi.fn(async () => undefined),
  };
  const events: Array<Record<string, unknown>> = [];
  const beneficiaries = {
    findById: vi.fn(() => ({ select: () => ({ session: async () => row }) })),
    find: vi.fn(() => ({ select: () => ({ sort: () => ({ limit: () => ({ lean: () => ({ exec: async () => [row] }) }) }) }) })),
    updateOne: vi.fn(),
  };
  const beneficiaryEvents = { create: vi.fn(async (docs: Array<Record<string, unknown>>) => { events.push(...docs); }) };
  const transactions = { runInTransaction: async <T>(work: (session: object) => Promise<T>) => work({ session: true }) };
  const service = new RecipientSafetyService(beneficiaries as never, beneficiaryEvents as never,
    {} as never, {} as never, {} as never, transactions as never);
  return { service, row, events, beneficiaries, beneficiaryEvents };
}

describe('P6.2.4 recipient safety review', () => {
  beforeEach(() => {
    vi.stubEnv('BENEFICIARY_NAME_POLICY_VERSION', 'human-review-v1');
    vi.stubEnv('BENEFICIARY_NAME_POLICY_MODE', 'HUMAN_REVIEW');
    vi.stubEnv('BENEFICIARY_VERIFICATION_VALIDITY_DAYS', '30');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('allows only Super Admin to list or decide exceptions', async () => {
    const h = harness();
    await expect(h.service.listExceptions({ userId: 'accountant', staffRole: 'ACCOUNTANT', roles: ['ADMIN'] }))
      .rejects.toThrow('Super Admin');
    await expect(h.service.reviewException({ userId: 'employee', staffRole: 'EMPLOYEE', roles: ['EMPLOYEE'] },
      h.row._id, 'REJECT', 'Evidence review rejected')).rejects.toThrow('Super Admin');
  });

  it('lists only masked recipient information and outstanding exception metadata', async () => {
    const h = harness(); h.row.verificationRegisteredNameEncrypted = null;
    const items = await h.service.listExceptions({ userId: 'sa-1', staffRole: 'SUPER_ADMIN', roles: ['ADMIN'] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: h.row._id, maskedDestination: 'te***@bank',
      providerReference: 'verify-ref-1', providerState: 'ACTIVE', nameDecision: 'MISMATCH' });
    expect(JSON.stringify(items)).not.toContain('encrypted-provider-name');
  });

  it('requires actual active provider mismatch evidence before approving a versioned name variation', async () => {
    const h = harness();
    h.row.verificationProviderState = 'INACTIVE';
    await expect(h.service.reviewException({ userId: 'sa-1', staffRole: 'SUPER_ADMIN', roles: ['ADMIN'] },
      h.row._id, 'APPROVE_NAME_VARIATION', 'Reviewed provider evidence and identity details'))
      .rejects.toThrow('versioned human-review policy');
    expect(h.row.verificationStatus).toBe('PENDING');
    expect(h.events).toHaveLength(0);
  });

  it('records an authorized correction request without creating verification evidence', async () => {
    const h = harness();
    const result = await h.service.reviewException({ userId: 'sa-1', staffRole: 'SUPER_ADMIN', roles: ['ADMIN'] },
      h.row._id, 'REQUEST_CUSTOMER_CORRECTION', 'Ask customer to correct account holder name');
    expect(result).toMatchObject({ decision: 'REQUEST_CUSTOMER_CORRECTION', verificationStatus: 'PENDING' });
    expect(h.row.verifiedAt).toBeNull();
    expect(h.row.verificationExpiresAt).toBeNull();
    expect(h.events[0]).toMatchObject({ actorId: 'sa-1', actorRole: 'SUPER_ADMIN', beneficiaryVersion: 2,
      providerReference: 'verify-ref-1', destinationFingerprint: 'destination-fingerprint' });
  });

  it('approves a name variation only under the explicit versioned review policy and audits reviewer evidence', async () => {
    const h = harness();
    const result = await h.service.reviewException({ userId: 'sa-1', staffRole: 'SUPER_ADMIN', roles: ['ADMIN'] },
      h.row._id, 'APPROVE_NAME_VARIATION', 'Reviewed active provider evidence and approved documented name variation');
    expect(result).toMatchObject({ decision: 'APPROVE_NAME_VARIATION', verificationStatus: 'VERIFIED' });
    expect(h.row.verificationNameDecision).toBe('APPROVED_VARIATION');
    expect(h.row.verificationNameReviewedBy).toBe('sa-1');
    expect(h.row.verificationNameReviewedAt).toBeInstanceOf(Date);
    expect(h.row.verificationExpiresAt).toBeInstanceOf(Date);
    expect(h.events[0]).toMatchObject({ action: 'APPROVE_NAME_VARIATION', actorId: 'sa-1',
      providerId: 'VERIFIER_A', providerEnvironment: 'SANDBOX', providerReference: 'verify-ref-1',
      destinationFingerprint: 'destination-fingerprint', verificationState: 'ACTIVE', nameDecision: 'APPROVED_VARIATION' });
  });

  it('rejects unsupported decisions and rejects a destination without marking it verified', async () => {
    const h = harness();
    await expect(h.service.reviewException({ userId: 'sa-1', staffRole: 'SUPER_ADMIN', roles: ['ADMIN'] },
      h.row._id, 'MARK_VERIFIED', 'Not allowed')).rejects.toThrow('supported recipient');
    const result = await h.service.reviewException({ userId: 'sa-1', staffRole: 'SUPER_ADMIN', roles: ['ADMIN'] },
      h.row._id, 'REJECT', 'Provider evidence does not establish a safe recipient');
    expect(result).toMatchObject({ decision: 'REJECT', verificationStatus: 'FAILED' });
    expect(h.row.active).toBe(false);
    expect(h.row.blocked).toBe(true);
    expect(h.row.approvalStatus).toBe('REJECTED');
    expect(h.row.verifiedAt).toBeNull();
  });
});
