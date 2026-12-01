import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentAuthorizationService } from '../src/modules/payment-authorization/payment-authorization.service.js';
import { TransactionAuthorizationSchema, PaymentInstructionSchema } from '../src/modules/payment-authorization/payment-authorization.schema.js';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { FundAuthorizationService } from '../src/modules/fund-authorization/fund-authorization.service.js';

const pickupId = '640000000000000000000001';
const customerId = '640000000000000000000002';
const employeeId = '640000000000000000000003';
const employeeUserId = '640000000000000000000004';
const divisionId = '640000000000000000000005';
const session = { id: 'mock-transaction' };
const at = new Date('2026-11-26T08:00:00Z');
const pickup = () => ({ _id: pickupId, customerId, divisionId, status: 'SUMMARY_READY', settlementPreference: 'CASH',
  assignment: { employeeProfileId: employeeId, assignedAt: at }, confirmation: { summaryHash: 'summary-1' },
  totals: { totalAmount: 5000 }, timestamps: { verifiedAt: at, weighingStartedAt: at, handoverAt: at } });
function chain<T>(value: T) {
  const query = Object.assign(Promise.resolve(value), { session: vi.fn(), select: vi.fn(), lean: vi.fn(), sort: vi.fn(), limit: vi.fn(), exec: vi.fn().mockResolvedValue(value) });
  for (const key of ['session', 'select', 'lean', 'sort', 'limit'] as const) query[key].mockReturnValue(query);
  return query;
}
function fixture() {
  const service = Object.create(PaymentAuthorizationService.prototype) as PaymentAuthorizationService;
  const authorizations = { findOne: vi.fn(), find: vi.fn(), create: vi.fn() };
  const instructions = { findOne: vi.fn(), find: vi.fn(), create: vi.fn() };
  const events = { create: vi.fn().mockResolvedValue([]), find: vi.fn() };
  const employees = { findById: vi.fn().mockReturnValue(chain({ _id: employeeId, userId: employeeUserId, status: 'APPROVED', divisionId })),
    findOne: vi.fn(), updateOne: vi.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }) };
  const users = { findById: vi.fn().mockReturnValue(chain({ status: 'ACTIVE' })) };
  const divisions = { findById: vi.fn().mockReturnValue(chain({ _id: divisionId, isActive: true })) };
  const beneficiaries = { findById: vi.fn() };
  const selections = { findOne: vi.fn(), updateOne: vi.fn() };
  const reservations = { findOne: vi.fn() };
  const fundAuthorization = { assertReadyForSettlement: vi.fn(), commitForPickup: vi.fn() };
  const pickups = { findById: vi.fn(), updateOne: vi.fn().mockResolvedValue({ matchedCount: 1, modifiedCount: 1 }) };
  Object.assign(service, { authorizations, instructions, events, employees, users, divisions, beneficiaries,
    selections, reservations, fundAuthorization, pickups, credentials: { findOne: vi.fn() } });
  Object.assign(service, { providerLinks: { findOne: vi.fn().mockReturnValue(chain({
    fundAccountId: 'fa_example', destinationFingerprint: 'fingerprint-v2' })) },
    recipientSafety: { checkBeforeAuthorization: vi.fn().mockResolvedValue({ safe: true,
      evidenceReference: 'approved-employee-identities' }) },
    verificationProvider: { id: 'APPROVED_PROVIDER', environment: 'SANDBOX', configurationReady: true,
      verificationCapabilities: { upiVerification: true, bankAccountVerification: true,
        recipientNameEvidence: true, beneficiaryRegistration: false } },
    payoutProvider: { id: 'DISABLED', environment: 'DISABLED', configurationReady: false,
      requiresBeneficiaryRegistration: false } });
  return { service, authorizations, instructions, events, employees, users, divisions, beneficiaries, selections, reservations, fundAuthorization, pickups };
}
beforeEach(() => { process.env.ENABLE_TRANSACTION_AUTHORIZATION = 'true'; });
afterEach(() => {
  delete process.env.ENABLE_TRANSACTION_AUTHORIZATION;
  delete process.env.ENABLE_ONLINE_PAYMENT_COMMITMENT;
  delete process.env.ENABLE_CUSTOMER_BENEFICIARIES;
  delete process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION;
  delete process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID;
  delete process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT;
  delete process.env.BENEFICIARY_NAME_POLICY_VERSION;
  delete process.env.BENEFICIARY_NAME_POLICY_MODE;
  delete process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS;
  delete process.env.SMS_PROVIDER;
  delete process.env.FAST2SMS_CHANNEL;
  delete process.env.FAST2SMS_API_KEY;
  delete process.env.ENABLE_PHYSICAL_CASH_CUSTODY;
  delete process.env.P7_ACCOUNTING_MAPPING_APPROVED;
});

describe('P5 transaction authorization and payment instruction', () => {
  it('fails closed when the gated completion code has no real SMS transport', async () => {
    const service = Object.create(SettlementsService.prototype) as SettlementsService;
    Object.assign(service, { pickupModel: { findOne: vi.fn().mockResolvedValue({ _id: pickupId,
      customerId, status: 'SUMMARY_READY' }) }, userModel: { findById: vi.fn().mockResolvedValue({ mobile: '9999999999' }) },
      paymentAuthorization: { enabled: () => true }, settlementModel: { findOne: vi.fn() } });
    process.env.SMS_PROVIDER = 'mock';
    await expect(service.getClosingCode(pickupId, customerId, { customerAcknowledged: true })).rejects.toThrow(/Secure SMS delivery/);
  });
  it('delivers a gated code after transaction commit without including it in the API response', async () => {
    const service = Object.create(SettlementsService.prototype) as SettlementsService;
    const sendOtp = vi.fn().mockResolvedValue(true);
    const expiresAt = new Date(Date.now() + 300000);
    const runInTransaction = vi.fn().mockResolvedValue({ codeToDeliver: '123456', pickupCode: 'AK-P5', expiresAt,
      authorization: { id: 'auth', purpose: 'CASH_RECEIPT_ACKNOWLEDGMENT', amountPaise: 5000,
        method: 'CASH', maskedDestination: null } });
    Object.assign(service, { pickupModel: { findOne: vi.fn().mockResolvedValue({ _id: pickupId,
      customerId, status: 'SUMMARY_READY' }) }, userModel: { findById: vi.fn().mockResolvedValue({ mobile: '9999999999' }) },
      settlementModel: { findOne: vi.fn().mockResolvedValue(null) }, paymentAuthorization: { enabled: () => true },
      transactionRunner: { runInTransaction }, smsService: { sendOtp } });
    process.env.SMS_PROVIDER = 'fast2sms';
    process.env.FAST2SMS_CHANNEL = 'sms';
    process.env.FAST2SMS_API_KEY = 'isolated-test-placeholder';
    const result = await service.getClosingCode(pickupId, customerId, { customerAcknowledged: true });
    expect(runInTransaction).toHaveBeenCalledOnce();
    expect(sendOtp).toHaveBeenCalledWith(
      '9999999999',
      '123456',
      'PICKUP_TRANSACTION_AUTHORIZATION',
      expect.objectContaining({
        authorizationId: 'auth',
      }),
    );
    expect(result).toMatchObject({ pickupCode: 'AK-P5', delivery: 'SMS' });
    expect(result).not.toHaveProperty('code');
  });
  it('indexes authorization history and permits transactional invalidation and replacement', () => {
    expect(TransactionAuthorizationSchema.indexes()).toEqual(expect.arrayContaining([
      expect.arrayContaining([{ pickupId: 1, createdAt: -1 }]),
    ]));
    expect(PaymentInstructionSchema.path('pickupId').options.unique).toBe(true);
  });
  it('freezes committed instruction identities, amount and destination snapshots', () => {
    for (const field of ['pickupId', 'customerId', 'employeeProfileId', 'assignedAt', 'divisionId',
      'summaryHash', 'amountPaise', 'method', 'beneficiaryId', 'beneficiaryVersion',
      'encryptedDestinationSnapshot', 'verificationReference', 'reservationId']) {
      expect(TransactionAuthorizationSchema.path(field).options.immutable, field).toBe(true);
    }
    for (const field of ['pickupId', 'settlementId', 'authorizationId', 'reservationId', 'employeeProfileId',
      'amountPaise', 'method', 'encryptedDestinationSnapshot', 'destinationKeyVersion', 'maskedDestination']) {
      expect(PaymentInstructionSchema.path(field).options.immutable, field).toBe(true);
    }
    expect(PaymentInstructionSchema.path('dispatchEligible').options.default).toBe(false);
  });
  it('rejects a customer outside the pickup before creating an authorization', async () => {
    const { service, authorizations } = fixture();
    await expect(service.prepare(pickup() as never, 'other', new Date(Date.now() + 300000), session as never)).rejects.toThrow(/does not belong/);
    expect(authorizations.create).not.toHaveBeenCalled();
  });
  it('requires recorded QR, weighing and handover in the gated flow', async () => {
    const { service, authorizations } = fixture();
    for (const key of ['verifiedAt', 'weighingStartedAt', 'handoverAt'] as const) {
      const item = pickup();
      delete (item.timestamps as Record<string, unknown>)[key];
      await expect(service.prepare(item as never, customerId, new Date(Date.now() + 300000), session as never)).rejects.toThrow(/QR, weighing and physical handover/);
    }
    expect(authorizations.create).not.toHaveBeenCalled();
  });
  it('rejects a stale or unsupported pickup state', async () => {
    const { service } = fixture();
    const item = { ...pickup(), status: 'CANCELLED' };
    await expect(service.prepare(item as never, customerId, new Date(Date.now() + 300000), session as never)).rejects.toThrow(/Final pickup summary/);
  });
  it('creates a cash acknowledgment snapshot with no online beneficiary or payment instruction', async () => {
    const { service, authorizations, instructions, events, pickups } = fixture();
    authorizations.findOne.mockReturnValue(chain(null));
    authorizations.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: 'authorization' }]);
    const row = await service.prepare(pickup() as never, customerId, new Date(Date.now() + 300000), session as never);
    expect(row).toMatchObject({ purpose: 'CASH_RECEIPT_ACKNOWLEDGMENT', method: 'CASH', amountPaise: 5000 });
    expect(authorizations.create).toHaveBeenCalledWith([expect.objectContaining({ beneficiaryId: null, amountPaise: 5000,
      summaryHash: 'summary-1', assignedAt: at })], { session, ordered: true });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'AUTHORIZATION_CREATED' })], { session, ordered: true });
    expect(pickups.updateOne).toHaveBeenCalledWith({ _id: pickupId },
      { $inc: { authorizationWriteVersion: 1 } }, { session });
    expect(instructions.create).not.toHaveBeenCalled();
  });
  it('keeps an existing physical handover bound to P5 when the P7 rollout flag is disabled', async () => {
    const { service, authorizations } = fixture();
    process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'false';
    process.env.P7_ACCOUNTING_MAPPING_APPROVED = 'true';
    authorizations.findOne.mockReturnValue(chain(null));
    authorizations.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: 'authorization' }]);
    const cashEvidence = { reservation: { _id: 'cash-reservation' }, handover: { _id: 'cash-handover' } };
    const hasPickupCashHandover = vi.fn().mockResolvedValue(true);
    const cashAuthorizationEvidence = vi.fn().mockResolvedValue(cashEvidence);
    Object.assign(service, { physicalCash: { hasPickupCashHandover, cashAuthorizationEvidence } });

    const row = await service.prepare(pickup() as never, customerId, new Date(Date.now() + 300000), session as never);
    expect(hasPickupCashHandover).toHaveBeenCalledWith(pickupId, session);
    expect(cashAuthorizationEvidence).toHaveBeenCalledWith(expect.anything(), session);
    expect(row).toMatchObject({ cashReservationId: 'cash-reservation', cashHandoverId: 'cash-handover' });
    expect(authorizations.create).toHaveBeenCalledWith([expect.objectContaining({ cashReservationId: 'cash-reservation',
      cashHandoverId: 'cash-handover', purpose: 'CASH_RECEIPT_ACKNOWLEDGMENT' })], { session, ordered: true });
  });
  it('requires the original physical handover evidence to verify a P5 challenge after the P7 gate is disabled', async () => {
    const { service, authorizations } = fixture();
    process.env.ENABLE_PHYSICAL_CASH_CUSTODY = 'false';
    const row = { _id: 'authorization', pickupId, customerId, employeeProfileId: employeeId, assignedAt: at, divisionId,
      purpose: 'CASH_RECEIPT_ACKNOWLEDGMENT', method: 'CASH', status: 'CHALLENGED', amountPaise: 5000,
      summaryHash: 'summary-1', selectionId: null, reservationId: null, cashReservationId: 'cash-reservation',
      cashHandoverId: 'cash-handover', expiresAt: new Date(Date.now() + 300000) };
    authorizations.findOne.mockReturnValue(chain(row));
    const cashEvidence = { reservation: { _id: 'cash-reservation' }, handover: { _id: 'cash-handover' } };
    const hasPickupCashHandover = vi.fn().mockResolvedValue(true);
    const assertCashAcknowledgmentReady = vi.fn().mockResolvedValue(cashEvidence);
    Object.assign(service, { physicalCash: { hasPickupCashHandover, assertCashAcknowledgmentReady } });

    await expect(service.assertChallenge(pickup() as never, employeeUserId, 'authorization', session as never, 'challenge-1'))
      .resolves.toBe(row);
    expect(assertCashAcknowledgmentReady).toHaveBeenCalledWith(expect.anything(), 'cash-reservation', 'cash-handover', session, 'challenge-1');
  });
  it('reuses a current cash snapshot and invalidates an outdated one before replacement', async () => {
    const { service, authorizations, events } = fixture();
    const existing = { _id: 'authorization', pickupId, customerId, employeeProfileId: employeeId, assignedAt: at,
      summaryHash: 'summary-1', amountPaise: 5000, method: 'CASH', selectionId: null, reservationId: null,
      status: 'CHALLENGED', expiresAt: new Date(Date.now() + 300000), correlationKey: 'old', save: vi.fn() };
    authorizations.findOne.mockReturnValueOnce(chain(existing)).mockReturnValueOnce(chain(existing));
    expect(await service.prepare(pickup() as never, customerId, new Date(Date.now() + 300000), session as never)).toBe(existing);
    const changed = { ...pickup(), totals: { totalAmount: 6000 } };
    authorizations.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: 'new' }]);
    await service.prepare(changed as never, customerId, new Date(Date.now() + 300000), session as never);
    expect(existing.status).toBe('INVALIDATED');
    expect(existing.save).toHaveBeenCalledWith({ session });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'AUTHORIZATION_INVALIDATED' })], { session, ordered: true });
  });
  it('rejects old or mismatched authorization identity when the OTP is checked', async () => {
    const { service, authorizations } = fixture();
    await expect(service.assertChallenge(pickup() as never, employeeUserId, null, session as never)).rejects.toThrow(/not issued/);
    authorizations.findOne.mockReturnValue(chain(null));
    await expect(service.assertChallenge(pickup() as never, employeeUserId, 'old', session as never)).rejects.toThrow(/no longer current/);
  });
  it('rejects online authorization without all three prerequisite flags and a real provider identifier', async () => {
    const { service, authorizations } = fixture();
    const item = { ...pickup(), settlementPreference: 'UPI' };
    await expect(service.prepare(item as never, customerId, new Date(Date.now() + 300000), session as never)).rejects.toThrow(/not configured/);
    process.env.ENABLE_ONLINE_PAYMENT_COMMITMENT = 'true';
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID = 'MOCK';
    await expect(service.prepare(item as never, customerId, new Date(Date.now() + 300000), session as never)).rejects.toThrow(/Approved beneficiary verification provider/);
    expect(authorizations.create).not.toHaveBeenCalled();
  });
  it('rejects an unverified or blocked beneficiary even with an approved customer selection', async () => {
    const { service, selections, beneficiaries, reservations, authorizations } = fixture();
    process.env.ENABLE_ONLINE_PAYMENT_COMMITMENT = 'true';
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID = 'APPROVED_PROVIDER';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.BENEFICIARY_NAME_POLICY_VERSION = 'v1';
    process.env.BENEFICIARY_NAME_POLICY_MODE = 'EXACT';
    process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS = '30';
    const selection = { _id: 'selection', beneficiaryId: 'beneficiary', employeeProfileId: employeeId, assignedAt: at,
      method: 'UPI', approvalStatus: 'APPROVED', approvedAt: at, verificationStatus: 'VERIFIED',
      summaryHash: 'summary-1', amountPaise: 5000, beneficiaryVersion: 1, encryptedDestinationSnapshot: 'ciphertext' };
    selections.findOne.mockReturnValue(chain(selection));
    beneficiaries.findById.mockReturnValueOnce(chain({ active: true, blocked: false, approvalStatus: 'APPROVED',
      verificationStatus: 'PENDING', verificationSource: 'NOT_CONFIGURED' }))
      .mockReturnValueOnce(chain({ active: true, blocked: true, approvalStatus: 'APPROVED',
        verificationStatus: 'VERIFIED', verificationSource: 'APPROVED_PROVIDER' }));
    reservations.findOne.mockReturnValue(chain({ state: 'RESERVED' }));
    const item = { ...pickup(), settlementPreference: 'UPI' };
    await expect(service.prepare(item as never, customerId, new Date(Date.now() + 300000), session as never)).rejects.toThrow(/verification/);
    await expect(service.prepare(item as never, customerId, new Date(Date.now() + 300000), session as never)).rejects.toThrow(/verification/);
    expect(authorizations.create).not.toHaveBeenCalled();
  });
  it('binds a verified, customer-approved online destination and exact reservation to the snapshot', async () => {
    const { service, selections, beneficiaries, reservations, authorizations, fundAuthorization } = fixture();
    process.env.ENABLE_ONLINE_PAYMENT_COMMITMENT = 'true';
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ID = 'APPROVED_PROVIDER';
    process.env.BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT = 'SANDBOX';
    process.env.BENEFICIARY_NAME_POLICY_VERSION = 'v1';
    process.env.BENEFICIARY_NAME_POLICY_MODE = 'EXACT';
    process.env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS = '30';
    selections.findOne.mockReturnValue(chain({ _id: 'selection', beneficiaryId: 'beneficiary', employeeProfileId: employeeId,
      assignedAt: at, method: 'UPI', approvalStatus: 'APPROVED', approvedAt: at, verificationStatus: 'VERIFIED',
      summaryHash: 'summary-1', amountPaise: 5000, beneficiaryVersion: 2, encryptedDestinationSnapshot: 'ciphertext',
      keyVersion: 1, maskedDestination: 'se***@bank', revision: 3 }));
    beneficiaries.findById.mockReturnValue(chain({ _id: 'beneficiary', customerId, active: true, blocked: false,
      approvalStatus: 'APPROVED', verificationStatus: 'VERIFIED', verificationSource: 'APPROVED_PROVIDER',
      verificationReference: 'provider-evidence', verifiedAt: at,
      verificationExpiresAt: new Date(Date.now() + 86_400_000),
      verificationVersion: 2, fingerprint: 'fingerprint-v2', verificationFingerprint: 'fingerprint-v2',
      verificationEnvironment: 'SANDBOX', verificationMethod: 'UPI',
      verificationRecipientReference: 'fa_example', verificationFundAccountId: 'fa_example',
      verificationNameDecision: 'EXACT_MATCH', verificationNamePolicyVersion: 'v1',
      version: 2, method: 'UPI' }));
    reservations.findOne.mockReturnValue(chain({ _id: 'reservation', state: 'RESERVED', summaryHash: 'summary-1',
      finalAmountPaise: 5000, employeePolicyRevision: 4, companyPolicyRevision: 5 }));
    authorizations.findOne.mockReturnValue(chain(null));
    authorizations.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: 'authorization' }]);
    const row = await service.prepare({ ...pickup(), settlementPreference: 'UPI' } as never,
      customerId, new Date(Date.now() + 300000), session as never);
    expect(row).toMatchObject({ purpose: 'ONLINE_PAYOUT_AUTHORIZATION', method: 'UPI', amountPaise: 5000,
      beneficiaryVersion: 2, encryptedDestinationSnapshot: 'ciphertext', reservationId: 'reservation' });
    expect(fundAuthorization.assertReadyForSettlement).toHaveBeenCalledWith(expect.anything(), session);
    expect(authorizations.create).toHaveBeenCalledWith([expect.objectContaining({ verificationReference: 'provider-evidence',
      employeePolicyRevision: 4, companyPolicyRevision: 5 })], { session, ordered: true });
  });
  it('commits cash authorization without making a payment instruction', async () => {
    const { service, instructions, events } = fixture();
    const row = { _id: 'authorization', pickupId, purpose: 'CASH_RECEIPT_ACKNOWLEDGMENT', method: 'CASH', status: 'CHALLENGED',
      amountPaise: 5000, currency: 'INR', summaryHash: 'summary-1', correlationKey: 'cash', save: vi.fn() };
    const outcome = await service.commit(row as never, pickup() as never, 'settlement', employeeUserId, session as never);
    expect(outcome.instruction).toBeNull();
    expect(row.status).toBe('COMMITTED');
    expect(instructions.create).not.toHaveBeenCalled();
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'AUTHORIZATION_COMMITTED' })], { session, ordered: true });
  });
  it('commits the exact online reservation and creates only a non-dispatchable instruction in the same session', async () => {
    const { service, fundAuthorization, instructions, selections, events, employees } = fixture();
    const row = { _id: 'authorization', pickupId, customerId, employeeProfileId: employeeId, divisionId, purpose: 'ONLINE_PAYOUT_AUTHORIZATION', method: 'UPI',
      status: 'CHALLENGED', amountPaise: 5000, currency: 'INR', summaryHash: 'summary-1', reservationId: 'reservation',
      selectionId: 'selection', encryptedDestinationSnapshot: 'ciphertext', destinationKeyVersion: 1,
      maskedDestination: 'se***@bank', correlationKey: 'online', save: vi.fn() };
    fundAuthorization.commitForPickup.mockResolvedValue({ _id: 'reservation' });
    instructions.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: 'instruction' }]);
    selections.updateOne.mockResolvedValue({ modifiedCount: 1 });
    const outcome = await service.commit(row as never, pickup() as never, 'settlement', employeeUserId, session as never);
    expect(outcome.instruction).toMatchObject({ state: 'COMMITTED_NOT_DISPATCHABLE', dispatchEligible: false, amountPaise: 5000 });
    expect(fundAuthorization.commitForPickup).toHaveBeenCalledWith(expect.anything(), employeeUserId, session);
    expect(employees.updateOne).toHaveBeenCalledWith({ _id: employeeId },
      { $inc: { operationalGateVersion: 1 } }, { session });
    expect(instructions.create).toHaveBeenCalledWith([expect.objectContaining({ settlementId: 'settlement',
      employeeProfileId: employeeId, encryptedDestinationSnapshot: 'ciphertext', dispatchEligible: false })], { session, ordered: true });
    expect(selections.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: 'selection', committedAt: null }), expect.anything(), { session });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'PAYMENT_INSTRUCTION_CREATED' })], { session, ordered: true });
  });
  it('rejects a changed beneficiary selection and leaves commitment to the enclosing transaction rollback', async () => {
    const { service, fundAuthorization, instructions, selections } = fixture();
    fundAuthorization.commitForPickup.mockResolvedValue({ _id: 'reservation' });
    instructions.create.mockResolvedValue([{ _id: 'instruction' }]);
    selections.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const row = { _id: 'authorization', employeeProfileId: employeeId, purpose: 'ONLINE_PAYOUT_AUTHORIZATION', method: 'UPI', status: 'CHALLENGED',
      reservationId: 'reservation', selectionId: 'selection', encryptedDestinationSnapshot: 'ciphertext',
      destinationKeyVersion: 1, maskedDestination: 'se***@bank', amountPaise: 5000 };
    await expect(service.commit(row as never, pickup() as never, 'settlement', employeeUserId, session as never)).rejects.toThrow(/destination changed/);
  });
  it('rejects a second commitment attempt', async () => {
    const { service, instructions } = fixture();
    await expect(service.commit({ status: 'COMMITTED' } as never, pickup() as never, 'settlement', employeeUserId, session as never)).rejects.toThrow(/already committed/);
    expect(instructions.create).not.toHaveBeenCalled();
  });
  it('keeps the legacy settlement entry point closed when P5 is enabled', async () => {
    const service = Object.create(SettlementsService.prototype) as SettlementsService;
    await expect(service.recordSettlement(pickupId, employeeUserId, {} as never)).rejects.toThrow(/completion code/);
  });
  it('commits exactly the final amount without marking the employee reservation utilized', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const service = Object.create(FundAuthorizationService.prototype) as FundAuthorizationService;
    const row = { _id: 'reservation', assignmentKey: `${pickupId}:${at.getTime()}`, pickupId,
      employeeProfileId: employeeId, divisionId, state: 'RESERVED', active: true,
      summaryHash: 'summary-1', finalAmountPaise: 5000, reservedPaise: 6000, committedPaise: 0, utilizedPaise: 0,
      companyPolicyRevision: 2, employeePolicyRevision: 3, approvalId: null, save: vi.fn() };
    const events = { create: vi.fn().mockResolvedValue([]) };
    Object.assign(service, { reservations: { findOne: vi.fn().mockReturnValue(chain(row)) }, events,
      approvals: { findById: vi.fn() }, divisions: { findById: vi.fn().mockReturnValue(chain({ _id: divisionId, isActive: true })) },
      policies: { findOneAndUpdate: vi.fn().mockResolvedValueOnce({ revision: 2 }).mockResolvedValueOnce({ revision: 3 }) },
      employees: { findById: vi.fn().mockReturnValue(chain({ status: 'APPROVED', userId: employeeUserId })) },
      users: { findById: vi.fn().mockReturnValue(chain({ status: 'ACTIVE' })) } });
    const committed = await service.commitForPickup({ ...pickup(), settlementPreference: 'UPI' } as never, employeeUserId, session as never);
    expect(committed.state).toBe('COMMITTED');
    expect(committed.committedPaise).toBe(5000);
    expect(committed.reservedPaise).toBe(0);
    expect(committed.utilizedPaise).toBe(0);
    expect(row.save).toHaveBeenCalledWith({ session });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RESERVATION_COMMITTED', newAmountPaise: 5000 })], { session, ordered: true });
  });
  it('rejects a stale final reservation before commitment', async () => {
    process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION = 'true';
    const service = Object.create(FundAuthorizationService.prototype) as FundAuthorizationService;
    const events = { create: vi.fn() };
    Object.assign(service, { reservations: { findOne: vi.fn().mockReturnValue(chain({ state: 'RESERVED',
      pickupId, summaryHash: 'previous-summary', finalAmountPaise: 5000, reservedPaise: 5000 })) }, events });
    await expect(service.commitForPickup({ ...pickup(), settlementPreference: 'UPI' } as never, employeeUserId, session as never))
      .rejects.toThrow(/current employee fund reservation/);
    expect(events.create).not.toHaveBeenCalled();
  });
});
