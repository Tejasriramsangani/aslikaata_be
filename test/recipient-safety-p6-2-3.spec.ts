import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecipientSafetyService, compareAssignedEmployeeDestination } from '../src/modules/payment-authorization/recipient-safety.service.js';
import { encryptDestination } from '../src/modules/beneficiaries/beneficiary-data.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';

const actor = { userId: 'aaaaaaaaaaaaaaaaaaaaaaaa', staffRole: StaffRole.SUPER_ADMIN };
const input = { method: 'UPI' as const, upiId: 'employee@okbank', displayName: 'Employee' };
function harness() {
  const employee = { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', divisionId: 'cccccccccccccccccccccccc',
    userId: 'dddddddddddddddddddddddd', status: 'APPROVED', paymentIdentityFingerprints: [] as Array<{
      method: string; fingerprint: string; active: boolean; approvedBy: string; approvedAt: Date }> };
  const employees = { findById: vi.fn(() => ({ session: async () => employee })),
    updateOne: vi.fn(async (_filter: unknown, update: { $push?: { paymentIdentityFingerprints: typeof employee.paymentIdentityFingerprints[number] };
      $set?: Record<string, unknown> }) => {
      if (update.$push) {
        const identity = update.$push.paymentIdentityFingerprints;
        if (employee.paymentIdentityFingerprints.some(row => row.fingerprint === identity.fingerprint)) return { modifiedCount: 0 };
        employee.paymentIdentityFingerprints.push(identity);
      } else if (employee.paymentIdentityFingerprints.length) {
        employee.paymentIdentityFingerprints[0].active = false;
      } else return { modifiedCount: 0 };
      return { modifiedCount: 1 };
    }) };
  const users = { findById: vi.fn(() => ({ session: async () => ({ status: 'ACTIVE' }) })) };
  const events = { create: vi.fn(async () => [{}]) };
  const transactions = { runInTransaction: vi.fn(async (work: (session: object) => Promise<unknown>) => work({})) };
  const service = new RecipientSafetyService({} as never, {} as never, employees as never,
    users as never, events as never, transactions as never);
  return { employee, employees, events, transactions, service };
}

describe('P6.2.3 approved employee destination screening', () => {
  beforeEach(() => {
    vi.stubEnv('BENEFICIARY_KEY_VERSION', '1');
    vi.stubEnv('ENCRYPTION_MASTER_KEY', '1'.repeat(64));
    vi.stubEnv('BENEFICIARY_FINGERPRINT_KEY', '2'.repeat(64));
    vi.stubEnv('EMPLOYEE_SELF_PAYMENT_POLICY', 'ASSIGNED_KNOWN_DESTINATIONS_V1');
  });
  afterEach(() => vi.unstubAllEnvs());
  it('enrolls a keyed fingerprint with an audit event, never raw destination', async () => {
    const h = harness();
    await h.service.enroll(actor as never, String(h.employee._id), input, 'Reviewed employee payment identity');
    expect(h.employee.paymentIdentityFingerprints).toHaveLength(1);
    const fingerprint = h.employee.paymentIdentityFingerprints[0].fingerprint;
    expect(fingerprint).toBe(encryptDestination('employee@okbank').fingerprint);
    expect(JSON.stringify(h.events.create.mock.calls)).not.toContain('employee@okbank');
    expect(compareAssignedEmployeeDestination(fingerprint, h.employee.paymentIdentityFingerprints as never,
      'ASSIGNED_KNOWN_DESTINATIONS_V1')).toBe('SELF_PAYMENT_CONFLICT');
  });
  it('rejects unprivileged enrollment and duplicate identifiers', async () => {
    const h = harness();
    await expect(h.service.enroll({ ...actor, staffRole: StaffRole.ACCOUNTANT } as never,
      String(h.employee._id), input, 'Reviewed employee payment identity')).rejects.toThrow('Super Admin');
    await h.service.enroll(actor as never, String(h.employee._id), input, 'Reviewed employee payment identity');
    await expect(h.service.enroll(actor as never, String(h.employee._id), input,
      'Reviewed employee payment identity')).rejects.toThrow('already enrolled');
    expect(h.events.create).toHaveBeenCalledTimes(1);
  });
  it('revoke excludes the old identifier from current conflict checks, with audit', async () => {
    const h = harness();
    await h.service.enroll(actor as never, String(h.employee._id), input, 'Reviewed employee payment identity');
    const fingerprint = h.employee.paymentIdentityFingerprints[0].fingerprint;
    await h.service.revoke(actor as never, String(h.employee._id), input, 'Identity no longer approved');
    expect(compareAssignedEmployeeDestination(fingerprint, h.employee.paymentIdentityFingerprints as never,
      'ASSIGNED_KNOWN_DESTINATIONS_V1')).toBe('INSUFFICIENT_EVIDENCE');
    expect(h.events.create).toHaveBeenCalledTimes(2);
  });
  it('requires known identities and an approved policy before online authorization', async () => {
    const h = harness();
    const beneficiary = { fingerprint: encryptDestination('customer@okbank').fingerprint };
    expect((await h.service.checkBeforeAuthorization(beneficiary as never, h.employee as never)).safe).toBe(false);
    await h.service.enroll(actor as never, String(h.employee._id), input, 'Reviewed employee payment identity');
    expect((await h.service.checkBeforeAuthorization(beneficiary as never, h.employee as never)).safe).toBe(true);
    vi.stubEnv('EMPLOYEE_SELF_PAYMENT_POLICY', '');
    expect((await h.service.checkBeforeAuthorization(beneficiary as never, h.employee as never)).safe).toBe(false);
  });
});
