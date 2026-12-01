import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BeneficiaryService } from '../src/modules/beneficiaries/beneficiary.service.js';
import { decryptDestination, encryptDestination, normalizeDestination, parseUpiPaymentQr, validUpiId } from '../src/modules/beneficiaries/beneficiary-data.js';
import { UnavailableBeneficiaryVerifier } from '../src/modules/beneficiaries/beneficiary-verifier.js';
import { BeneficiarySchema, PickupBeneficiarySelectionSchema } from '../src/modules/beneficiaries/beneficiary.schema.js';

const pickupId = '640000000000000000000001';
const customerId = '640000000000000000000002';
const otherCustomer = '640000000000000000000003';
const employeeId = '640000000000000000000004';
const profileId = '640000000000000000000005';
const divisionId = '640000000000000000000006';
const session = { id: 'mock-transaction' };
const activePickup = () => ({ _id: pickupId, customerId, divisionId, status: 'SUMMARY_READY',
  assignment: { employeeProfileId: profileId, assignedAt: new Date('2026-11-26T08:00:00Z') },
  confirmation: { summaryHash: 'current' }, totals: { totalAmount: 5000 } });
const chained = <T>(value: T) => {
  const chain = Object.assign(Promise.resolve(value), { session: vi.fn(), select: vi.fn(), sort: vi.fn(), limit: vi.fn(), lean: vi.fn(), exec: vi.fn().mockResolvedValue(value) });
  chain.session.mockReturnValue(chain); chain.select.mockReturnValue(chain); chain.sort.mockReturnValue(chain); chain.limit.mockReturnValue(chain); chain.lean.mockReturnValue(chain);
  return chain;
};

beforeEach(() => {
  process.env.ENCRYPTION_MASTER_KEY = '0123456789abcdef'.repeat(4);
  process.env.BENEFICIARY_FINGERPRINT_KEY = 'abcdef0123456789'.repeat(4);
  process.env.BENEFICIARY_KEY_VERSION = '1';
});
afterEach(() => {
  delete process.env.ENABLE_CUSTOMER_BENEFICIARIES;
  delete process.env.BENEFICIARY_FINGERPRINT_KEY;
  delete process.env.BENEFICIARY_KEY_VERSION;
});

function fixture() {
  const service = Object.create(BeneficiaryService.prototype) as BeneficiaryService;
  const beneficiaries = { find: vi.fn(), findOne: vi.fn(), findById: vi.fn(), create: vi.fn(), updateMany: vi.fn() };
  const selections = { findOne: vi.fn(), find: vi.fn(), create: vi.fn() };
  const events = { create: vi.fn().mockResolvedValue([]), find: vi.fn() };
  const pickups = { findById: vi.fn() };
  const employees = { findOne: vi.fn() };
  const users = { findById: vi.fn() };
  const divisions = { findById: vi.fn().mockImplementation(() => chained({ _id: divisionId, isActive: true })) };
  const credentials = { findOne: vi.fn() };
  const customerProfiles = { find: vi.fn() };
  Object.assign(service, { beneficiaries, selections, events, pickups, employees, users, divisions, credentials, customerProfiles,
    verifier: new UnavailableBeneficiaryVerifier(), transactions: { runInTransaction: (fn: (session: typeof session) => Promise<unknown>) => fn(session) } });
  return { service, beneficiaries, selections, events, pickups, employees, users, divisions, credentials, customerProfiles };
}

describe('P4 payment destination validation and protection', () => {
  it('validates UPI addresses without treating format as provider verification', () => {
    expect(validUpiId('seller@okbank')).toBe(true);
    expect(validUpiId('seller at bank')).toBe(false);
    expect(normalizeDestination({ method: 'UPI', upiId: 'Seller@OkBank', displayName: 'Seller' })).toEqual({ method: 'UPI', canonical: 'seller@okbank', masked: 'se***@okbank', displayName: 'Seller' });
  });
  it('validates bank account and IFSC without inventing bank name', () => {
    expect(normalizeDestination({ method: 'BANK_TRANSFER', accountNumber: '123456789012', ifsc: 'ABCD0123456', accountHolderName: 'Test Seller' }))
      .toEqual({ method: 'BANK_TRANSFER', canonical: 'ABCD0123456:123456789012', masked: 'Account ••••9012 · ABCD0123456', displayName: 'Test Seller' });
    expect(() => normalizeDestination({ method: 'BANK_TRANSFER', accountNumber: '123456789012', ifsc: 'INVALID', accountHolderName: 'Test Seller' })).toThrow(/IFSC/);
  });
  it('parses only a UPI payment URI and ignores embedded amount or transaction instructions', () => {
    expect(parseUpiPaymentQr('upi://pay?pa=seller%40okbank&pn=Test%20Seller&am=999999&tn=ignore'))
      .toEqual({ upiId: 'seller@okbank', displayName: 'Test Seller' });
    expect(() => parseUpiPaymentQr('https://example.com/pay?pa=seller@okbank')).toThrow(/UPI payment QR/);
    expect(() => parseUpiPaymentQr('upi://pay?pa=a@bank&pa=b@bank')).toThrow(/invalid destination/);
  });
  it('encrypts full destinations and uses stable keyed fingerprints for duplicates', () => {
    const first = encryptDestination('ABCD0123456:123456789012');
    const second = encryptDestination('ABCD0123456:123456789012');
    expect(first.encrypted).not.toContain('123456789012');
    expect(first.encrypted).not.toBe(second.encrypted);
    expect(first.fingerprint).toBe(second.fingerprint);
    expect(decryptDestination(first.encrypted, first.keyVersion)).toBe('ABCD0123456:123456789012');
  });
  it('fails closed when the fingerprint key is missing', () => {
    delete process.env.BENEFICIARY_FINGERPRINT_KEY;
    expect(() => encryptDestination('seller@okbank')).toThrow(/fingerprint key/);
  });
  it('does not fabricate a verification result without a provider', async () => {
    await expect(new UnavailableBeneficiaryVerifier().verify('UPI', 'encrypted-only')).resolves.toEqual({ status: 'PENDING', source: 'NOT_CONFIGURED' });
  });
  it('declares unique active-destination and active-pickup indexes for deployment verification', () => {
    expect(BeneficiarySchema.indexes()).toEqual(expect.arrayContaining([
      expect.arrayContaining([{ customerId: 1, method: 1, fingerprint: 1 }, expect.objectContaining({ unique: true, partialFilterExpression: { active: true } })]),
      expect.arrayContaining([{ customerId: 1, isDefault: 1 }, expect.objectContaining({ unique: true, partialFilterExpression: { isDefault: true, active: true } })]),
    ]));
    expect(PickupBeneficiarySelectionSchema.indexes()).toEqual(expect.arrayContaining([
      expect.arrayContaining([{ pickupId: 1 }, expect.objectContaining({ unique: true, partialFilterExpression: { active: true } })]),
    ]));
  });
});

describe('P4 beneficiary authorization and lifecycle', () => {
  it('keeps all new routes inert while the feature is disabled', async () => {
    const { service, beneficiaries } = fixture();
    expect(await service.listCustomer(customerId)).toEqual({ enabled: false, items: [] });
    await expect(service.addCustomer(customerId, { method: 'UPI', upiId: 'seller@okbank', displayName: 'Seller' })).rejects.toThrow(/not enabled/);
    expect(beneficiaries.create).not.toHaveBeenCalled();
  });
  it('stores encrypted UPI details, pending verification, masked response and an audit event in one session', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, beneficiaries, users, events } = fixture();
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    beneficiaries.findOne.mockReturnValue(chained(null));
    beneficiaries.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: '640000000000000000000011', createdAt: new Date() }]);
    const result = await service.addCustomer(customerId, { method: 'UPI', upiId: 'seller@okbank', displayName: 'Seller' });
    expect(result).toMatchObject({ maskedDestination: 'se***@okbank', verificationStatus: 'PENDING', approvalStatus: 'APPROVED' });
    expect(JSON.stringify(result)).not.toContain('seller@okbank');
    expect(beneficiaries.create).toHaveBeenCalledWith([expect.objectContaining({ encryptedDestination: expect.any(String), keyVersion: 1, verificationStatus: 'PENDING' })], { session, ordered: true });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'BENEFICIARY_CREATED', customerId })], { session, ordered: true });
  });
  it('rejects a duplicate destination before creating another beneficiary', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, beneficiaries, users } = fixture();
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    beneficiaries.findOne.mockReturnValue(chained({ _id: 'existing' }));
    await expect(service.addCustomer(customerId, { method: 'UPI', upiId: 'seller@okbank', displayName: 'Seller' })).rejects.toThrow(/already saved/);
    expect(beneficiaries.create).not.toHaveBeenCalled();
  });
  it('does not accept a mock VERIFIED result as production provider verification', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, beneficiaries, users } = fixture();
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    beneficiaries.findOne.mockReturnValue(chained(null));
    Object.assign(service, { verifier: { verify: vi.fn().mockResolvedValue({ status: 'VERIFIED', source: 'MOCK', reference: 'test-only' }) } });
    await expect(service.addCustomer(customerId, { method: 'UPI', upiId: 'seller@okbank', displayName: 'Seller' })).rejects.toThrow(/not configured/);
    expect(beneficiaries.create).not.toHaveBeenCalled();
  });
  it('denies an authenticated customer access to another customer’s pickup', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups } = fixture();
    pickups.findById.mockReturnValue(chained({ customerId: otherCustomer }));
    await expect(service.pickupMethods(pickupId, customerId, 'CUSTOMER')).rejects.toThrow(/does not belong/);
  });
  it('denies an employee who is not currently assigned to the pickup', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, employees, users } = fixture();
    pickups.findById.mockReturnValue(chained({ customerId, assignment: { employeeProfileId: 'other' } }));
    employees.findOne.mockReturnValue(chained({ _id: profileId, userId: employeeId, status: 'APPROVED', divisionId }));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    await expect(service.pickupMethods(pickupId, employeeId, 'EMPLOYEE')).rejects.toThrow(/assigned employee/);
  });
  it('denies an assigned employee outside the pickup Service Location', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, employees, users, divisions } = fixture();
    const otherLocation = '640000000000000000000099';
    pickups.findById.mockReturnValue(chained(activePickup()));
    employees.findOne.mockReturnValue(chained({ _id: profileId, userId: employeeId, status: 'APPROVED', divisionId: otherLocation }));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    divisions.findById.mockImplementation((id: string) => chained({ _id: id, isActive: true }));
    await expect(service.pickupMethods(pickupId, employeeId, 'EMPLOYEE')).rejects.toThrow(/Service Location/);
  });
  it('rejects an Accountant query for a different Service Location', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, credentials, selections } = fixture();
    credentials.findOne.mockReturnValue(chained({ divisionId }));
    await expect(service.adminList({ userId: 'accountant', staffRole: 'ACCOUNTANT' } as never, '640000000000000000000099')).rejects.toThrow(/Outside assigned Service Location/);
    expect(selections.findOne).not.toHaveBeenCalled();
  });
  it('limits Accountant audit history to pickups in the assigned Service Location', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, credentials, selections, beneficiaries, customerProfiles, events } = fixture();
    credentials.findOne.mockReturnValue(chained({ divisionId }));
    selections.find.mockReturnValue(chained([{ pickupId, divisionId, customerId,
      beneficiaryId: '640000000000000000000011', revision: 1, approvalStatus: 'APPROVED', amountPaise: 5000 }]));
    beneficiaries.find.mockReturnValue(chained([{ _id: '640000000000000000000011', customerId, maskedDestination: 'se***@okbank' }]));
    customerProfiles.find.mockReturnValue(chained([{ userId: customerId, fullName: 'Test Seller' }]));
    events.find.mockReturnValue(chained([]));
    await service.adminList({ userId: 'accountant', staffRole: 'ACCOUNTANT' } as never);
    expect(selections.find).toHaveBeenCalledWith({ divisionId });
    expect(events.find).toHaveBeenCalledWith({ pickupId: { $in: [pickupId] } });
  });
  it('blocks a selection against a stale summary or stale revision before creating a snapshot', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, users, beneficiaries, selections } = fixture();
    pickups.findById.mockReturnValue(chained({ _id: pickupId, customerId, divisionId, status: 'SUMMARY_READY',
      assignment: { employeeProfileId: profileId, assignedAt: new Date() }, confirmation: { summaryHash: 'current' }, totals: { totalAmount: 5000 } }));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    beneficiaries.findOne.mockReturnValue(chained({ _id: '640000000000000000000010', customerId, active: true, blocked: false, approvalStatus: 'APPROVED' }));
    await expect(service.selectCustomer(pickupId, customerId, '640000000000000000000010', 0, 'old')).rejects.toThrow(/summary changed/);
    selections.findOne.mockReturnValue(chained({ revision: 2 }));
    await expect(service.selectCustomer(pickupId, customerId, '640000000000000000000010', 1, 'current')).rejects.toThrow(/destination changed/);
    expect(selections.create).not.toHaveBeenCalled();
  });
  it('records a customer-controlled selection with the backend amount, assignment and encrypted snapshot', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, users, beneficiaries, selections, events } = fixture();
    pickups.findById.mockReturnValue(chained(activePickup()));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    const beneficiary = { _id: '640000000000000000000010', customerId, active: true, blocked: false, version: 1,
      method: 'UPI', approvalStatus: 'APPROVED', verificationStatus: 'PENDING', maskedDestination: 'se***@okbank',
      encryptedDestination: 'ciphertext', keyVersion: 1 };
    beneficiaries.findOne.mockReturnValue(chained(beneficiary));
    selections.findOne.mockReturnValue(chained(null));
    selections.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: '640000000000000000000012' }]);
    const selected = await service.selectCustomer(pickupId, customerId, beneficiary._id, 0, 'current');
    expect(selected).toMatchObject({ approvalStatus: 'APPROVED', verificationStatus: 'PENDING', payoutEligible: false, amountPaise: 5000 });
    expect(selections.create).toHaveBeenCalledWith([expect.objectContaining({ amountPaise: 5000, summaryHash: 'current',
      encryptedDestinationSnapshot: 'ciphertext', employeeProfileId: profileId, revision: 1 })], { session, ordered: true });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'CUSTOMER_BENEFICIARY_SELECTED' })], { session, ordered: true });
  });
  it('refreshes an uncommitted selection after provider verification instead of retaining a pending snapshot', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, users, beneficiaries, selections } = fixture();
    pickups.findById.mockReturnValue(chained(activePickup()));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    const beneficiary = { _id: '640000000000000000000010', customerId, active: true, blocked: false,
      version: 1, method: 'UPI', approvalStatus: 'APPROVED', verificationStatus: 'VERIFIED',
      encryptedDestination: 'ciphertext', keyVersion: 1, maskedDestination: 'se***@okbank' };
    beneficiaries.findOne.mockReturnValue(chained(beneficiary));
    const current = { _id: '640000000000000000000012', beneficiaryId: beneficiary._id,
      beneficiaryVersion: 1, revision: 1, active: true, approvalStatus: 'APPROVED',
      verificationStatus: 'PENDING', summaryHash: 'current', amountPaise: 5000,
      save: vi.fn().mockResolvedValue(undefined) };
    selections.findOne.mockReturnValue(chained(current));
    selections.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{
      ...docs[0], _id: '640000000000000000000013' }]);
    const selected = await service.selectCustomer(pickupId, customerId, beneficiary._id, 1, 'current');
    expect(current.active).toBe(false);
    expect(selected).toMatchObject({ verificationStatus: 'VERIFIED', revision: 2 });
    expect(selections.create).toHaveBeenCalledTimes(1);
  });
  it('denies employee self-approval through the customer-controlled decision endpoint', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups } = fixture();
    pickups.findById.mockReturnValue(chained({ customerId }));
    await expect(service.decideCustomer(pickupId, employeeId, true, 1)).rejects.toThrow(/does not belong/);
  });
  it('records an employee-assisted proposal as customer approval pending, with no transfer or journal', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, employees, users, beneficiaries, selections, events } = fixture();
    pickups.findById.mockReturnValue(chained(activePickup()));
    employees.findOne.mockReturnValue(chained({ _id: profileId, userId: employeeId, status: 'APPROVED', divisionId }));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    beneficiaries.findOne.mockReturnValue(chained(null));
    beneficiaries.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: '640000000000000000000011' }]);
    selections.findOne.mockReturnValue(chained(null));
    selections.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: '640000000000000000000012' }]);
    const selected = await service.proposeEmployee(pickupId, employeeId, { method: 'UPI', upiId: 'seller@okbank', displayName: 'Seller' }, 0, 'current');
    expect(selected).toMatchObject({ approvalStatus: 'PENDING', verificationStatus: 'PENDING', amountPaise: 5000 });
    expect(beneficiaries.create).toHaveBeenCalledWith([expect.objectContaining({ origin: 'EMPLOYEE_ASSISTED', approvalStatus: 'PENDING' })], { session, ordered: true });
    expect(selections.create).toHaveBeenCalledWith([expect.objectContaining({ approvalStatus: 'PENDING', selectedByRole: 'EMPLOYEE', amountPaise: 5000 })], { session, ordered: true });
    expect(events.create).toHaveBeenCalledTimes(3);
  });
  it('lets the authenticated customer approve a current assisted selection without marking it verified', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, users, beneficiaries, selections, events } = fixture();
    pickups.findById.mockReturnValue(chained(activePickup()));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    const selected = { _id: '640000000000000000000012', pickupId, customerId, employeeProfileId: profileId,
      assignedAt: activePickup().assignment.assignedAt, beneficiaryId: '640000000000000000000011', beneficiaryVersion: 1,
      approvalStatus: 'PENDING', verificationStatus: 'PENDING', revision: 1, summaryHash: 'current', amountPaise: 5000,
      save: vi.fn().mockResolvedValue(undefined) };
    const beneficiary = { _id: selected.beneficiaryId, customerId, active: true, blocked: false, version: 1,
      origin: 'EMPLOYEE_ASSISTED', proposedForPickupId: pickupId, approvalStatus: 'PENDING', save: vi.fn().mockResolvedValue(undefined) };
    selections.findOne.mockReturnValue(chained(selected));
    beneficiaries.findOne.mockReturnValue(chained(beneficiary));
    const result = await service.decideCustomer(pickupId, customerId, true, 1);
    expect(result).toMatchObject({ approvalStatus: 'APPROVED', verificationStatus: 'PENDING' });
    expect(selected.save).toHaveBeenCalledWith({ session });
    expect(beneficiary.approvalStatus).toBe('APPROVED');
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'CUSTOMER_BENEFICIARY_APPROVED' })], { session, ordered: true });
  });
  it('records customer rejection without promoting the assisted beneficiary to an approved method', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, pickups, users, beneficiaries, selections, events } = fixture();
    pickups.findById.mockReturnValue(chained(activePickup()));
    users.findById.mockReturnValue(chained({ status: 'ACTIVE' }));
    const selected = { _id: '640000000000000000000012', pickupId, customerId, employeeProfileId: profileId,
      assignedAt: activePickup().assignment.assignedAt, beneficiaryId: '640000000000000000000011', beneficiaryVersion: 1,
      approvalStatus: 'PENDING', verificationStatus: 'PENDING', revision: 1, summaryHash: 'current', amountPaise: 5000,
      save: vi.fn().mockResolvedValue(undefined) };
    const beneficiary = { _id: selected.beneficiaryId, customerId, active: true, blocked: false, version: 1,
      origin: 'EMPLOYEE_ASSISTED', proposedForPickupId: pickupId, approvalStatus: 'PENDING', save: vi.fn().mockResolvedValue(undefined) };
    selections.findOne.mockReturnValue(chained(selected));
    beneficiaries.findOne.mockReturnValue(chained(beneficiary));
    const result = await service.decideCustomer(pickupId, customerId, false, 1);
    expect(result).toMatchObject({ approvalStatus: 'REJECTED' });
    expect(beneficiary.approvalStatus).toBe('REJECTED');
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'CUSTOMER_BENEFICIARY_REJECTED' })], { session, ordered: true });
  });
  it('prevents deactivation from changing a beneficiary linked to a committed destination snapshot', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, beneficiaries, selections } = fixture();
    const row = { _id: '640000000000000000000011', customerId, active: true, save: vi.fn() };
    beneficiaries.findOne.mockReturnValue(chained(row));
    selections.findOne.mockReturnValue(chained({ committedAt: new Date() }));
    await expect(service.deactivate(customerId, row._id)).rejects.toThrow(/Committed payment destination/);
    expect(row.active).toBe(true);
    expect(row.save).not.toHaveBeenCalled();
  });
  it('replaces destination details with a new version and pending provider verification', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, beneficiaries, selections, events } = fixture();
    const previous = { _id: '640000000000000000000011', customerId, active: true, isDefault: true,
      version: 1, save: vi.fn().mockResolvedValue(undefined) };
    beneficiaries.findOne.mockReturnValueOnce(chained(previous)).mockReturnValueOnce(chained(null));
    selections.findOne.mockReturnValue(chained(null));
    beneficiaries.create.mockImplementation(async (docs: Array<Record<string, unknown>>) => [{ ...docs[0], _id: '640000000000000000000012' }]);
    const result = await service.replace(customerId, previous._id, { method: 'UPI', upiId: 'new@okbank', displayName: 'Updated Seller' });
    expect(result).toMatchObject({ id: '640000000000000000000012', version: 2, verificationStatus: 'PENDING' });
    expect(previous.active).toBe(false);
    expect(previous.replacedById).toBe('640000000000000000000012');
    expect(beneficiaries.create).toHaveBeenCalledWith([expect.objectContaining({ version: 2, replacesId: previous._id,
      approvalStatus: 'APPROVED', verificationStatus: 'PENDING' })], { session, ordered: true });
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'BENEFICIARY_REPLACED' })], { session, ordered: true });
  });
  it('limits beneficiary blocking to Super Admin and a stated reason', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, beneficiaries } = fixture();
    await expect(service.block({ userId: 'accountant', staffRole: 'ACCOUNTANT' } as never, '640000000000000000000011', 'Suspected misuse')).rejects.toThrow(/Super Admin/);
    expect(beneficiaries.findById).not.toHaveBeenCalled();
  });
  it('blocks a compromised destination after commitment without changing the committed instruction', async () => {
    process.env.ENABLE_CUSTOMER_BENEFICIARIES = 'true';
    const { service, beneficiaries, selections, events } = fixture();
    const row = { _id: '640000000000000000000011', customerId, active: true, blocked: false,
      isDefault: true, version: 1, save: vi.fn().mockResolvedValue(undefined) };
    beneficiaries.findById.mockReturnValue(chained(row));
    selections.findOne.mockReturnValue(chained({ committedAt: new Date() }));
    await service.block({ userId: 'super-admin', staffRole: 'SUPER_ADMIN' } as never,
      row._id, 'Confirmed destination compromise');
    expect(row.blocked).toBe(true);
    expect(row.isDefault).toBe(false);
    expect(selections.findOne).not.toHaveBeenCalled();
    expect(events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'BENEFICIARY_BLOCKED' })],
      { session, ordered: true });
  });
});
