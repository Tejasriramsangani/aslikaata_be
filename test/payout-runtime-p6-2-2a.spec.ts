import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { PayoutClaimService } from '../src/modules/payment-authorization/payout-claim.service.js';
import { PayoutRuntimeService } from '../src/modules/payment-authorization/payout-runtime.service.js';
import { assertPayoutRuntimeReady, readPayoutRuntimeConfig } from '../src/modules/payment-authorization/payout-runtime.config.js';
import { disabledPayoutProvider, type PayoutProvider, type PayoutResult } from '../src/modules/payment-authorization/payout-execution.js';

const accepted: PayoutResult = { outcome: 'ACCEPTED', providerPayoutReference: 'provider-ref', observedAt: new Date() };

function harness() {
  const row = { _id: 'instruction-1', idempotencyKey: 'pickup:p1:p5-payment', pickupId: 'pickup-1',
    settlementId: 'settlement-1', authorizationId: 'auth-1', reservationId: 'reservation-1',
    customerId: 'customer-1', employeeProfileId: 'employee-1', divisionId: 'division-1',
    amountPaise: 5000, currency: 'INR', method: 'UPI', maskedDestination: 'a***@bank',
    encryptedDestinationSnapshot: 'encrypted-test-only', state: 'DISPATCH_ELIGIBLE', dispatchEligible: true,
    releaseReference: 'approved-test-release', claimOwner: null as string | null,
    claimExpiresAt: null as Date | null, claimVersion: 0, submissionIntentAt: null as Date | null,
    providerOperationId: null as string | null, providerPayoutReference: null as string | null,
    nextAttemptAt: null as Date | null, attemptCount: 0, providerId: null as string | null,
    payoutProviderId: 'ISOLATED_ADAPTER', payoutProviderEnvironment: 'SANDBOX',
    fundingSourceFingerprint: createHash('sha256').update('qa-funding-source').digest('hex') };
  const audit: Array<{ action: string; operationId: string; claimVersion: number }> = [];
  let insideTransaction = false;
  const read = () => ({ session: async () => row, select: () => ({ exec: async () => row,
    lean: () => ({ exec: async () => row }) }),
    lean: () => ({ exec: async () => row }), exec: async () => row });
  const model = {
    findById: vi.fn(read),
    findOne: vi.fn((filter?: { state?: string; dispatchEligible?: boolean; claimOwner?: string; claimVersion?: number }) => ({
      session: async () => filter?.claimOwner && (row.claimOwner !== filter.claimOwner
        || row.claimVersion !== filter.claimVersion || (filter.state !== undefined && row.state !== filter.state)) ? null : row,
      select: () => ({ exec: async () => row }),
      sort: () => ({ exec: async () => filter?.state && row.state !== filter.state ? null : row }),
      exec: async () => filter?.state && row.state !== filter.state ? null : row })),
    find: vi.fn((filter?: { state?: string }) => ({ sort: () => ({ limit: () => ({ exec: async () =>
      !filter?.state || row.state === filter.state ? [row] : [] }) }) })),
    findOneAndUpdate: vi.fn((filter: { state?: string | { $in: string[] }; claimExpiresAt?: unknown }, update: {
      $set: Record<string, unknown>; $inc?: { claimVersion?: number } }) => ({ exec: async () => {
      if (typeof filter.state === 'string' && row.state !== filter.state) return null;
      if (typeof filter.state === 'object' && !filter.state.$in.includes(row.state)) return null;
      if (filter.claimExpiresAt && row.claimExpiresAt && row.claimExpiresAt > new Date()) return null;
      Object.assign(row, update.$set);
      row.claimVersion += update.$inc?.claimVersion || 0;
      return { ...row };
    } })),
    updateOne: vi.fn((filter: { state?: string; claimOwner?: string; claimVersion?: number; submissionIntentAt?: null }, update: {
      $set?: Record<string, unknown>; $inc?: { attemptCount?: number } }) => {
      const execute = async () => {
        if (filter.state && row.state !== filter.state) return { modifiedCount: 0 };
        if (filter.claimOwner && row.claimOwner !== filter.claimOwner) return { modifiedCount: 0 };
        if (filter.claimVersion !== undefined && row.claimVersion !== filter.claimVersion) return { modifiedCount: 0 };
        if ('submissionIntentAt' in filter && filter.submissionIntentAt === null && row.submissionIntentAt) return { modifiedCount: 0 };
        Object.assign(row, update.$set); row.attemptCount += update.$inc?.attemptCount || 0;
        return { modifiedCount: 1 };
      };
      let inFlight: ReturnType<typeof execute> | undefined;
      const once = () => { inFlight ??= execute(); return inFlight; };
      return Object.assign(Promise.resolve().then(once), { exec: once });
    }),
  };
  const claim = new PayoutClaimService(model as never);
  const creation = vi.fn(async () => {
    expect(insideTransaction).toBe(false);
    expect(row.submissionIntentAt).toBeInstanceOf(Date);
    expect(row.providerOperationId).toMatch(/^[a-f0-9]{32}$/);
    return accepted;
  });
  const enquiry = vi.fn(async () => ({ outcome: 'PROCESSING' as const, providerPayoutReference: 'provider-ref', observedAt: new Date() }));
  const provider: PayoutProvider = { ...disabledPayoutProvider, id: 'ISOLATED_ADAPTER', environment: 'SANDBOX',
    configurationReady: true, fundingAccountIdentity: 'test-company-funding', idempotentSubmission: true,
    capabilities: { ...disabledPayoutProvider.capabilities, upiPayouts: true, bankPayouts: true,
      idempotency: true, statusEnquiry: true, providerManagedFunding: false },
    payoutCreation: { supported: true, execute: creation },
    fundingEnquiry: { supported: true, execute: async () => 50_000 },
    statusEnquiry: { supported: true, execute: enquiry } };
  const transaction = { runInTransaction: async <T>(work: (session: object) => Promise<T>): Promise<T> => {
    insideTransaction = true;
    try { return await work({}); } finally { insideTransaction = false; }
  } };
  const eventProcessor = { process: vi.fn(async () => { row.state = 'SUCCESSFUL'; }) };
  const auditModel = { create: vi.fn(async (events: Array<{ action: string; operationId: string; claimVersion: number }>) => { audit.push(...events); }),
    findOne: (filter: { action: string; claimVersion: number }) => ({ session: async () =>
      audit.find(event => event.action === filter.action && event.claimVersion === filter.claimVersion) || null }) };
  const fundingConnectivity = { id: 'INDEPENDENT_FUNDING', environment: 'SANDBOX', configurationReady: true,
    sourceId: 'qa-funding-source', compatiblePayoutProviderIds: ['ISOLATED_ADAPTER'],
    balanceEnquiry: { supported: true, execute: vi.fn(async () => 50_000) } };
  const service = new PayoutRuntimeService(model as never, {} as never, {} as never, {} as never,
    {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
    auditModel as never,
    transaction as never, claim, eventProcessor as never, {} as never, provider,
    { check: async () => ({ safe: false }) }, undefined,
    { id: 'INDEPENDENT_VERIFIER', environment: 'SANDBOX', configurationReady: true,
      requiresBeneficiaryRegistration: false,
      verificationCapabilities: { upiVerification: true, bankAccountVerification: true,
        recipientNameEvidence: true, beneficiaryRegistration: false } } as never,
    fundingConnectivity as never);
  (service as unknown as { assertSourceReady: () => Promise<void> }).assertSourceReady = vi.fn(async () => undefined);
  return { service, row, model, provider, creation, enquiry, audit, auditModel, transaction, claim, eventProcessor, fundingConnectivity };
}

function sourceHarness() {
  const h = harness();
  h.row.state = 'COMMITTED_NOT_DISPATCHABLE'; h.row.dispatchEligible = false; h.row.releaseReference = null as never;
  const authorization = { status: 'COMMITTED', purpose: 'ONLINE_PAYOUT_AUTHORIZATION', committedAt: new Date(),
    amountPaise: 5000, currency: 'INR', pickupId: h.row.pickupId, reservationId: h.row.reservationId,
    divisionId: h.row.divisionId, customerId: h.row.customerId, employeeProfileId: h.row.employeeProfileId,
    beneficiaryId: 'beneficiary-1', beneficiaryVersion: 1, selectionId: 'selection-1',
    method: 'UPI', maskedDestination: 'a***@bank',
    customerApprovedAt: new Date(), verifiedAt: new Date(), summaryHash: 'summary-1' };
  const reservation = { state: 'COMMITTED', committedPaise: 5000, summaryHash: 'summary-1',
    pickupId: h.row.pickupId, divisionId: h.row.divisionId, employeeProfileId: h.row.employeeProfileId,
    companyPolicyRevision: 1, employeePolicyRevision: 1 };
  const settlement = { status: 'COMPLETED', payoutStatus: 'PENDING_CONFIRMATION', amount: 5000,
    type: 'UPI', pickupId: h.row.pickupId };
  const pickup = { customerId: h.row.customerId, assignment: { employeeProfileId: h.row.employeeProfileId },
    confirmation: { summaryHash: 'summary-1' }, totals: { totalAmount: 5000 } };
  const beneficiary = { _id: 'beneficiary-1', active: true, blocked: false, approvalStatus: 'APPROVED',
    verificationStatus: 'VERIFIED', verificationSource: 'INDEPENDENT_VERIFIER', verificationReference: 'verification-1',
    verifiedAt: new Date(), verificationExpiresAt: new Date(Date.now() + 86_400_000),
    verificationVersion: 1, fingerprint: 'fingerprint-1', verificationFingerprint: 'fingerprint-1',
    verificationEnvironment: 'SANDBOX', verificationMethod: 'UPI', verificationRecipientReference: null,
    verificationFundAccountId: null,
    verificationNameDecision: 'EXACT_MATCH', verificationNamePolicyVersion: 'v1',
    version: 1, customerId: h.row.customerId, method: 'UPI' };
  const selection = { active: true, committedAt: new Date(), approvalStatus: 'APPROVED',
    verificationStatus: 'VERIFIED', summaryHash: 'summary-1', amountPaise: 5000,
    customerId: h.row.customerId, employeeProfileId: h.row.employeeProfileId, beneficiaryId: 'beneficiary-1',
    beneficiaryVersion: 1, divisionId: h.row.divisionId, method: 'UPI', maskedDestination: 'a***@bank' };
  const employee = { userId: 'employee-user-1', status: 'APPROVED' };
  const customer = { status: 'ACTIVE' };
  const employeeUser = { status: 'ACTIVE' };
  const company = { active: true, suspended: false, revision: 1 };
  const employeePolicy = { active: true, suspended: false, revision: 1 };
  const safety = { check: vi.fn(async () => ({ safe: true, evidenceReference: 'recipient-check-1' })) };
  const posting = { accountId: vi.fn(async () => 'account-id') };
  let providerLink: { recipientReference: string; destinationFingerprint: string } | null = {
    recipientReference: 'provider-recipient-ref', destinationFingerprint: 'fingerprint-1' };
  const providerLinks = { findOne: () => {
    const query = { where: () => query, equals: () => query, select: () => query, session: () => query,
      exec: async () => providerLink };
    return query;
  } };
  const findById = (value: unknown) => ({ findById: () => {
    const query = { select: () => query, session: async () => value };
    return query;
  } });
  const users = { findById: (id: string) => ({ session: async () => id === 'employee-user-1' ? employeeUser : customer }) };
  const service = new PayoutRuntimeService(h.model as never, findById(authorization) as never,
    findById(pickup) as never, findById(beneficiary) as never, findById(selection) as never,
    findById(reservation) as never, { findOne: (filter: { key: string }) => ({ session: async () =>
      filter.key === 'COMPANY' ? company : employeePolicy }) } as never,
    findById(settlement) as never, findById(employee) as never, users as never,
    h.auditModel as never, h.transaction as never, h.claim, h.eventProcessor as never,
    posting as never, h.provider, safety, providerLinks as never);
  // Inject independent verification and funding adapters after the payout mapping model.
  (service as unknown as { verificationProvider: unknown }).verificationProvider = {
    id: 'INDEPENDENT_VERIFIER', environment: 'SANDBOX', configurationReady: true,
    requiresBeneficiaryRegistration: false,
    verificationCapabilities: { upiVerification: true, bankAccountVerification: true,
      recipientNameEvidence: true, beneficiaryRegistration: false },
  };
  const fundingConnectivity = {
    id: 'INDEPENDENT_FUNDING', environment: 'SANDBOX', configurationReady: true,
    sourceId: 'qa-funding-source', compatiblePayoutProviderIds: ['ISOLATED_ADAPTER'],
    balanceEnquiry: { supported: true, execute: vi.fn(async () => 50_000) },
  };
  (service as unknown as { fundingConnectivity: unknown }).fundingConnectivity = fundingConnectivity;
  return { ...h, service, authorization, reservation, settlement, pickup, beneficiary,
    selection, employee, customer, employeeUser, company, employeePolicy, safety, posting, fundingConnectivity,
    setProviderLink: (value: { recipientReference: string; destinationFingerprint: string } | null) => { providerLink = value; } };
}

describe('P6.2.2A isolated payout runtime', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('PAYOUT_EXECUTION_ENABLED', 'true');
    vi.stubEnv('PAYOUT_PROVIDER_ID', 'ISOLATED_ADAPTER'); vi.stubEnv('PAYOUT_PROVIDER_ENVIRONMENT', 'SANDBOX');
    vi.stubEnv('PAYOUT_CREDENTIAL_REFERENCE', 'test-secret-reference');
    vi.stubEnv('PAYOUT_WEBHOOK_SECRET_REFERENCE', 'test-webhook-reference');
    vi.stubEnv('PAYOUT_FUNDING_ACCOUNT_ID', 'test-company-funding');
    vi.stubEnv('PAYOUT_FUNDING_SOURCE_ID', 'qa-funding-source');
    vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_PROVIDER_ID', 'INDEPENDENT_FUNDING');
    vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_ENVIRONMENT', 'SANDBOX');
    vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ID', 'INDEPENDENT_VERIFIER');
    vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT', 'SANDBOX');
    vi.stubEnv('PAYOUT_EMERGENCY_SUSPENDED', 'false');
    vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'true');
    vi.stubEnv('PAYOUT_DISBURSEMENT_ACCOUNT_CODE', 'BANK');
    vi.stubEnv('BENEFICIARY_NAME_POLICY_VERSION', 'v1');
    vi.stubEnv('BENEFICIARY_NAME_POLICY_MODE', 'EXACT');
    vi.stubEnv('BENEFICIARY_VERIFICATION_VALIDITY_DAYS', '30');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('stays disabled in production even when execution flags are set', async () => {
    const h = harness(); vi.stubEnv('NODE_ENV', 'production');
    await expect(h.service.runOnce('instruction-1')).rejects.toThrow('configuration is unavailable');
    expect(h.creation).not.toHaveBeenCalled();
  });

  it('allows only explicit non-production sandbox execution and keeps production disabled', () => {
    const sandbox = readPayoutRuntimeConfig({ NODE_ENV: 'development', PAYOUT_EXECUTION_ENABLED: 'true',
      PAYOUT_PROVIDER_ID: 'ISOLATED_ADAPTER', PAYOUT_PROVIDER_ENVIRONMENT: 'SANDBOX',
      PAYOUT_CREDENTIAL_REFERENCE: 'sandbox-credential-ref', PAYOUT_FUNDING_SOURCE_ID: 'sandbox-funding' } as NodeJS.ProcessEnv);
    expect(sandbox.enabled).toBe(true);
    const production = readPayoutRuntimeConfig({ NODE_ENV: 'production', PAYOUT_EXECUTION_ENABLED: 'true',
      PAYOUT_PROVIDER_ID: 'PROVIDER', PAYOUT_PROVIDER_ENVIRONMENT: 'SANDBOX',
      PAYOUT_CREDENTIAL_REFERENCE: 'credential-ref', PAYOUT_FUNDING_SOURCE_ID: 'funding' } as NodeJS.ProcessEnv);
    expect(production.enabled).toBe(false);
  });

  it('fails closed for missing or incompatible provider configuration', () => {
    const h = harness(); vi.stubEnv('PAYOUT_PROVIDER_ENVIRONMENT', 'PRODUCTION');
    expect(() => readPayoutRuntimeConfig()).toThrow('isolated sandbox');
    vi.stubEnv('PAYOUT_PROVIDER_ENVIRONMENT', 'SANDBOX');
    vi.stubEnv('PAYOUT_CREDENTIAL_REFERENCE', '');
    expect(() => assertPayoutRuntimeReady(readPayoutRuntimeConfig(), h.provider, true)).toThrow('configuration is unavailable');
  });

  it('claims once, persists intent before the external call, and never treats acceptance as success', async () => {
    const h = harness();
    expect(await h.service.runOnce('instruction-1')).toMatchObject({ state: 'PROVIDER_ACCEPTED' });
    expect(h.creation).toHaveBeenCalledOnce();
    expect(h.row.state).toBe('PROVIDER_ACCEPTED');
    expect(h.row.attemptCount).toBe(1);
    expect(h.audit.map(event => event.action)).toEqual(['CLAIM_ACQUIRED', 'SUBMISSION_INTENT',
      'PROVIDER_SUBMISSION_ATTEMPT', 'PROVIDER_RESPONSE']);
    expect(await h.service.runOnce('instruction-1')).toBeNull();
    expect(h.creation).toHaveBeenCalledOnce();
  });

  it('preserves operation identity and obligation after a lost response; recovery enquires without resubmitting', async () => {
    const h = harness(); h.creation.mockRejectedValueOnce(new Error('network lost'));
    expect(await h.service.runOnce('instruction-1')).toMatchObject({ state: 'UNKNOWN_OUTCOME' });
    const operationId = h.row.providerOperationId;
    expect(h.row.attemptCount).toBe(1);
    expect(await h.service.runOnce('instruction-1')).toBeNull();
    expect(h.creation).toHaveBeenCalledOnce();
    expect(h.row.state).toBe('UNKNOWN_OUTCOME');
    expect(operationId).toMatch(/^[a-f0-9]{32}$/);
    expect(h.enquiry).not.toHaveBeenCalled();
    h.row.claimExpiresAt = new Date(0);
    expect(await h.service.recover('instruction-1')).toMatchObject({ state: 'UNKNOWN_OUTCOME' });
    expect(h.enquiry).toHaveBeenCalledWith(operationId);
    expect(h.creation).toHaveBeenCalledOnce();
  });

  it('never reroutes an uncertain committed payout after provider configuration changes', async () => {
    const h = harness(); h.creation.mockRejectedValueOnce(new Error('response lost'));
    await h.service.runOnce('instruction-1');
    const originalProviderId = h.row.payoutProviderId;
    h.row.claimExpiresAt = new Date(0);
    vi.stubEnv('PAYOUT_PROVIDER_ID', 'DIFFERENT_ADAPTER');
    await expect(h.service.recover('instruction-1')).rejects.toThrow('configuration is unavailable');
    expect(h.row.payoutProviderId).toBe(originalProviderId);
    expect(h.enquiry).not.toHaveBeenCalled();
    expect(h.creation).toHaveBeenCalledOnce();
  });

  it('rate limits enquiry scheduling without issuing a replacement payout', async () => {
    const h = harness();
    h.creation.mockRejectedValueOnce(new Error('provider throttled'));
    h.provider.errorNormalization.supported = true;
    h.provider.errorNormalization.execute = vi.fn(async () => ({ code: 'RATE_LIMITED' as const,
      submissionMayHaveOccurred: true, retryAfterMs: 120_000 }));
    const started = Date.now();
    expect(await h.service.runOnce('instruction-1')).toMatchObject({ state: 'UNKNOWN_OUTCOME' });
    expect(h.row.nextAttemptAt?.getTime()).toBeGreaterThanOrEqual(started + 120_000);
    expect(h.audit.map(event => event.action)).toContain('SUBMISSION_RATE_LIMITED');
    expect(h.creation).toHaveBeenCalledOnce();
  });

  it('rejects a stale claim before it can submit', async () => {
    const h = harness();
    h.model.updateOne.mockImplementationOnce(() => ({ exec: async () => ({ modifiedCount: 0 }) }));
    await expect(h.service.runOnce('instruction-1')).rejects.toThrow('claim expired');
    expect(h.creation).not.toHaveBeenCalled();
  });

  it('allows only one atomic claim and preserves a single attempt', async () => {
    const h = harness();
    const first = await h.claim.claim('instruction-1', 'worker-a');
    const second = await h.claim.claim('instruction-1', 'worker-b');
    expect(first?.claimOwner).toBe('worker-a');
    expect(second).toBeNull();
    expect(h.row.claimVersion).toBe(1);
    expect(h.creation).not.toHaveBeenCalled();
  });

  it('does not submit when funding is insufficient', async () => {
    const h = harness();
    h.fundingConnectivity.balanceEnquiry.execute = vi.fn(async () => 1);
    await expect(h.service.runOnce('instruction-1')).rejects.toThrow('funding is insufficient');
    expect(h.row.submissionIntentAt).toBeNull();
    expect(h.creation).not.toHaveBeenCalled();
  });

  it('fails closed before claiming when a required payout method or funding pairing is unsupported', async () => {
    const unsupportedMethod = harness();
    unsupportedMethod.provider.capabilities.upiPayouts = false;
    await expect(unsupportedMethod.service.runOnce('instruction-1')).rejects.toThrow('does not support this payment method');
    expect(unsupportedMethod.model.findOneAndUpdate).not.toHaveBeenCalled();
    expect(unsupportedMethod.creation).not.toHaveBeenCalled();

    const incompatibleFunding = harness();
    incompatibleFunding.fundingConnectivity.compatiblePayoutProviderIds = ['OTHER_ADAPTER'];
    await expect(incompatibleFunding.service.runOnce('instruction-1')).rejects.toThrow('unavailable or incompatible');
    expect(incompatibleFunding.creation).not.toHaveBeenCalled();
    expect(incompatibleFunding.row.submissionIntentAt).toBeNull();
  });

  it('never treats malformed provider response as confirmed payment', async () => {
    const h = harness();
    h.creation.mockResolvedValueOnce({ outcome: 'SUCCESSFUL', observedAt: new Date('invalid') });
    expect(await h.service.runOnce('instruction-1')).toMatchObject({ state: 'UNKNOWN_OUTCOME' });
    expect(h.row.providerPayoutReference).toBeNull();
    expect(h.eventProcessor.process).not.toHaveBeenCalled();
  });

  it('rejects stale result writes after another worker takes ownership', async () => {
    const h = harness();
    h.creation.mockImplementationOnce(async () => {
      h.row.claimVersion += 1;
      h.row.claimOwner = 'new-worker';
      return accepted;
    });
    await expect(h.service.runOnce('instruction-1')).rejects.toThrow('Stale payout worker');
    expect(h.row.state).toBe('SUBMISSION_IN_PROGRESS');
  });

  it('honors emergency suspension switched on after a claim but before provider submission', async () => {
    const h = harness();
    h.fundingConnectivity.balanceEnquiry.execute = vi.fn(async () => {
      vi.stubEnv('PAYOUT_EMERGENCY_SUSPENDED', 'true');
      return 50_000;
    });
    await expect(h.service.runOnce('instruction-1')).rejects.toThrow('suspended');
    expect(h.row.submissionIntentAt).toBeInstanceOf(Date);
    expect(h.creation).not.toHaveBeenCalled();
  });

  it('escalates unsupported status enquiry without another payout', async () => {
    const h = harness(); h.row.state = 'UNKNOWN_OUTCOME'; h.row.submissionIntentAt = new Date();
    h.row.providerOperationId = 'same-operation'; h.row.providerId = 'ISOLATED_ADAPTER'; h.row.claimExpiresAt = new Date(0);
    h.provider.statusEnquiry.supported = false;
    expect(await h.service.recover('instruction-1')).toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
    expect(h.creation).not.toHaveBeenCalled();
    expect(h.enquiry).not.toHaveBeenCalled();
  });

  it('prevents automatic release of an expired claim after durable submission intent', async () => {
    const h = harness(); h.row.state = 'DISPATCH_CLAIMED';
    h.row.claimExpiresAt = new Date(0); h.row.submissionIntentAt = new Date();
    const recover = await h.service.recoverExpiredUnsubmitted('instruction-1');
    expect(recover).toBe(false);
    expect(h.row.state).toBe('DISPATCH_CLAIMED');
  });

  it('suspends new submissions but allows safe status enquiries', async () => {
    const h = harness(); vi.stubEnv('PAYOUT_EMERGENCY_SUSPENDED', 'true');
    await expect(h.service.runOnce('instruction-1')).rejects.toThrow('suspended');
    expect(h.creation).not.toHaveBeenCalled();
    expect(h.audit.map(event => event.action)).toEqual(['SUBMISSION_SUSPENDED']);
    await expect(h.service.runOnce('instruction-1')).rejects.toThrow('suspended');
    expect(h.audit.map(event => event.action)).toEqual(['SUBMISSION_SUSPENDED']);
    h.row.state = 'UNKNOWN_OUTCOME'; h.row.submissionIntentAt = new Date();
    h.row.providerOperationId = 'same-operation'; h.row.providerId = 'ISOLATED_ADAPTER'; h.row.claimExpiresAt = new Date(0);
    expect(await h.service.recover('instruction-1')).toMatchObject({ state: 'UNKNOWN_OUTCOME' });
    expect(h.creation).not.toHaveBeenCalled();
  });

  it('requires authenticated evidence before provider-reported success becomes authoritative', async () => {
    const h = harness(); h.creation.mockResolvedValueOnce({ outcome: 'SUCCESSFUL', observedAt: new Date() });
    expect(await h.service.runOnce('instruction-1')).toMatchObject({ state: 'PENDING_CONFIRMATION' });
    expect(h.eventProcessor.process).not.toHaveBeenCalled();
    expect(h.row.state).toBe('PENDING_CONFIRMATION');
  });

  it('routes raw evidence through the existing verifier and event processor', async () => {
    const h = harness(); const rawEvidence = Buffer.from('{"event":"opaque"}');
    h.creation.mockResolvedValueOnce({ outcome: 'SUCCESSFUL', observedAt: new Date(), rawEvidence });
    expect(await h.service.runOnce('instruction-1')).toMatchObject({ state: 'SUCCESSFUL' });
    expect(h.eventProcessor.process).toHaveBeenCalledWith(expect.objectContaining({ rawBody: rawEvidence, source: 'SUBMISSION_RESPONSE' }));
  });

  it('routes authenticated status-enquiry response bytes through the same event boundary', async () => {
    const h = harness(); const rawEvidence = Buffer.from('{"status":"completed"}');
    h.row.state = 'UNKNOWN_OUTCOME'; h.row.submissionIntentAt = new Date();
    h.row.providerOperationId = 'same-operation'; h.row.providerId = 'ISOLATED_ADAPTER'; h.row.claimExpiresAt = new Date(0);
    h.enquiry.mockResolvedValueOnce({ outcome: 'SUCCESSFUL', observedAt: new Date(), rawEvidence });
    expect(await h.service.recover('instruction-1')).toMatchObject({ state: 'SUCCESSFUL' });
    expect(h.eventProcessor.process).toHaveBeenCalledWith(expect.objectContaining({ providerId: 'ISOLATED_ADAPTER',
      environment: 'SANDBOX', source: 'STATUS_ENQUIRY', rawBody: rawEvidence }));
  });

  it('explicitly releases only a current source-backed instruction', async () => {
    const h = sourceHarness();
    expect(await h.service.release('instruction-1', 'controlled-release-1')).toBe(true);
    expect(h.row.state).toBe('DISPATCH_ELIGIBLE');
    expect(h.row.dispatchEligible).toBe(true);
    expect(h.posting.accountId).toHaveBeenCalledTimes(2);
    expect(h.audit.map(event => event.action)).toEqual(['DISPATCH_RELEASED']);
    await expect(h.service.release('instruction-1', 'controlled-release-1')).rejects.toThrow('not eligible');
  });

  it('automatically releases an OTP-committed instruction only after source and funding revalidation', async () => {
    const h = sourceHarness();
    const runtime = h.service as unknown as { prepareAutomaticDispatch: (id: string, config: ReturnType<typeof readPayoutRuntimeConfig>) => Promise<boolean> };
    expect(await runtime.prepareAutomaticDispatch('instruction-1', readPayoutRuntimeConfig())).toBe(true);
    expect(h.row.state).toBe('DISPATCH_ELIGIBLE');
    expect(h.row.dispatchEligible).toBe(true);
    expect(h.row.releaseReference).toBeNull();
    expect(h.audit.map(event => event.action)).toContain('AUTOMATIC_DISPATCH_ELIGIBLE');
    expect(h.fundingConnectivity.balanceEnquiry.execute).toHaveBeenCalledTimes(1);
  });

  it('automatically claims and submits a ready OTP-committed UPI instruction from the worker path', async () => {
    const h = sourceHarness();
    expect(await h.service.runNext()).toMatchObject({ instructionId: 'instruction-1', state: 'PROVIDER_ACCEPTED' });
    expect(h.row.submissionIntentAt).toBeInstanceOf(Date);
    expect(h.creation).toHaveBeenCalledWith(expect.objectContaining({ method: 'UPI', amountPaise: 5000 }));
    expect(h.audit.map(event => event.action)).toContain('AUTOMATIC_DISPATCH_ELIGIBLE');
  });

  it('submits a bank instruction through the same committed destination and amount binding', async () => {
    const h = sourceHarness();
    h.row.method = 'BANK_TRANSFER'; h.authorization.method = 'BANK_TRANSFER';
    h.selection.method = 'BANK_TRANSFER'; h.beneficiary.method = 'BANK_TRANSFER';
    h.beneficiary.verificationMethod = 'BANK_TRANSFER'; h.settlement.type = 'BANK_TRANSFER';
    await h.service.release('instruction-1', 'test-only-bank-release');
    expect(await h.service.runOnce('instruction-1')).toMatchObject({ state: 'PROVIDER_ACCEPTED' });
    expect(h.creation).toHaveBeenCalledWith(expect.objectContaining({ method: 'BANK_TRANSFER', amountPaise: 5000 }));
  });

  it('rejects unverified beneficiary and stale authorization amount', async () => {
    const h = sourceHarness(); h.beneficiary.verificationStatus = 'PENDING';
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
    expect(h.row.state).toBe('COMMITTED_NOT_DISPATCHABLE');
    h.beneficiary.verificationStatus = 'VERIFIED'; h.authorization.amountPaise = 4000;
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
  });

  it('rejects absent employee self-payment evidence and missing accounting approval', async () => {
    const h = sourceHarness(); h.safety.check.mockResolvedValueOnce({ safe: false, evidenceReference: 'recipient-check-1' });
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('self-payment safeguard');
    vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'false');
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('accounting mapping');
    expect(h.row.state).toBe('COMMITTED_NOT_DISPATCHABLE');
  });

  it('blocks suspended policies, wrong locations and unconfirmed settlements', async () => {
    const h = sourceHarness(); h.company.suspended = true;
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
    h.company.suspended = false; h.reservation.divisionId = 'other-location';
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
    h.reservation.divisionId = 'division-1'; h.settlement.payoutStatus = 'CONFIRMED';
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
  });

  it('blocks a changed payment method or destination after customer authorization', async () => {
    const h = sourceHarness(); h.selection.method = 'BANK_TRANSFER';
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
    h.selection.method = 'UPI'; h.authorization.maskedDestination = 'changed@bank';
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
  });

  it('never dispatches a cash instruction through an online provider', async () => {
    const h = sourceHarness();
    h.row.method = 'CASH'; h.authorization.method = 'CASH'; h.selection.method = 'CASH';
    h.beneficiary.method = 'CASH'; h.settlement.type = 'CASH';
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
    expect(h.creation).not.toHaveBeenCalled();
  });

  it('binds a required provider fund account to the existing instruction without changing its amount', async () => {
    const h = sourceHarness();
    Object.assign(h.provider, { requiresBeneficiaryRegistration: true,
      capabilities: { ...h.provider.capabilities, beneficiaryRegistration: true },
      beneficiaryRegistration: { supported: true, execute: async () => ({}) } });
    await h.service.release('instruction-1', 'release');
    await h.service.runOnce('instruction-1');
    expect(h.creation).toHaveBeenCalledWith(expect.objectContaining({
      providerRecipientReference: 'provider-recipient-ref', method: 'UPI', amountPaise: 5000,
    }));
  });

  it('accepts separate verification and funding organizations when payout registration is not required', async () => {
    const h = sourceHarness();
    await h.service.release('instruction-1', 'release');
    await h.service.runOnce('instruction-1');
    expect(h.creation).toHaveBeenCalledWith(expect.objectContaining({ method: 'UPI', amountPaise: 5000 }));
    expect(h.creation.mock.calls[0][0]).not.toHaveProperty('providerRecipientReference');
    expect(h.beneficiary.verificationSource).toBe('INDEPENDENT_VERIFIER');
    expect(h.fundingConnectivity.id).toBe('INDEPENDENT_FUNDING');
  });

  it('blocks dispatch if the approved beneficiary has no matching provider registration', async () => {
    const h = sourceHarness();
    Object.assign(h.provider, { requiresBeneficiaryRegistration: true,
      capabilities: { ...h.provider.capabilities, beneficiaryRegistration: true },
      beneficiaryRegistration: { supported: true, execute: async () => ({}) } });
    h.setProviderLink(null);
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('not registered');
    expect(h.creation).not.toHaveBeenCalled();
    expect(h.row.state).toBe('COMMITTED_NOT_DISPATCHABLE');
  });
  it('holds a newly blocked beneficiary while preserving enquiry for an already submitted payout', async () => {
    const h = sourceHarness();
    h.beneficiary.blocked = true;
    await expect(h.service.release('instruction-1', 'release')).rejects.toThrow('stale or inconsistent');
    expect(h.creation).not.toHaveBeenCalled();
    h.row.state = 'UNKNOWN_OUTCOME';
    h.row.submissionIntentAt = new Date();
    h.row.providerOperationId = 'existing-operation'; h.row.providerId = 'ISOLATED_ADAPTER';
    h.row.claimExpiresAt = new Date(0);
    expect(await h.service.recover('instruction-1')).toMatchObject({ state: 'UNKNOWN_OUTCOME' });
    expect(h.enquiry).toHaveBeenCalledWith('existing-operation');
    expect(h.creation).not.toHaveBeenCalled();
  });
});
