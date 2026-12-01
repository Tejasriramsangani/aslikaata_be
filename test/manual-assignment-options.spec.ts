import { describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';

const LOCATION = '64b000000000000000000001';
const PICKUP = '64b000000000000000000002';
const EMPLOYEE = '64b000000000000000000003';
const USER = '64b000000000000000000004';
const VEHICLE = '64b000000000000000000005';

function query<T>(value: T) {
  const result = {
    select: vi.fn(() => result),
    sort: vi.fn(() => result),
    lean: vi.fn(async () => value),
  };
  return result;
}

function serviceFor(_role = 'ADMIN', _credentialLocation = LOCATION) {
  const pickupModel = { findById: vi.fn(() => query({ divisionId: LOCATION, status: 'SCHEDULED', assignment: null })) };
  const employeeProfileModel = { find: vi.fn(() => query([
    { _id: EMPLOYEE, userId: USER, employeeCode: 'AK-EMP-TEST-1', fullName: 'Test Picker', designation: 'Collection Executive', divisionId: LOCATION, status: 'APPROVED', onDuty: true },
  ])) };
  const userModel = { find: vi.fn(() => query([{ _id: USER, roles: ['EMPLOYEE'], status: 'ACTIVE' }])) };
  const employeeDocModel = { find: vi.fn(() => query([])) };
  const vehicleModel = { find: vi.fn(() => ({ select: vi.fn(() => ({ sort: vi.fn(() => ({ lean: vi.fn(async () => [
    { _id: VEHICLE, name: 'QA Vehicle', registrationNumber: 'QA-VEH-1', vehicleType: 'CARGO_AUTO', divisionId: LOCATION, capacityKg: 400, maxStops: 6, status: 'ACTIVE' },
  ]) })) })) })) };
  const service = Object.assign(Object.create(PickupsService.prototype), {
    pickupModel,
    employeeProfileModel,
    userModel,
    employeeDocModel,
    vehicleModel,
  }) as PickupsService;
  return { service, pickupModel, employeeProfileModel, userModel, employeeDocModel, vehicleModel };
}

describe('manual pickup assignment options', () => {
  it('returns employees and vehicles across locations with current eligibility', async () => {
    const harness = serviceFor();
    await expect(harness.service.getManualAssignmentOptions(PICKUP, USER, 'ADMIN')).resolves.toMatchObject({
      employees: [{ id: EMPLOYEE, name: 'Test Picker', code: 'AK-EMP-TEST-1', designation: 'Collection Executive', divisionId: LOCATION, profileStatus: 'APPROVED', onDuty: true, accountStatus: 'ACTIVE', eligible: true, reason: null }],
      vehicles: [{ id: VEHICLE, name: 'QA Vehicle', registrationNumber: 'QA-VEH-1', vehicleType: 'CARGO_AUTO', divisionId: LOCATION, capacityKg: 400, maxStops: 6, status: 'ACTIVE', eligible: true, reason: null }],
    });
    expect(harness.employeeProfileModel.find).toHaveBeenCalledWith({});
    expect(harness.userModel.find).toHaveBeenCalledWith(expect.objectContaining({ _id: { $in: [USER] } }));
    expect(harness.vehicleModel.find).toHaveBeenCalledWith({});
  });

  it('shows unavailable employees with account and document reasons', async () => {
    const inactiveAccount = serviceFor();
    (inactiveAccount.userModel.find as any).mockReturnValue(query([]));
    await expect(inactiveAccount.service.getManualAssignmentOptions(PICKUP, USER, 'ADMIN')).resolves.toMatchObject({ employees: [{ eligible: false, reason: expect.stringContaining('Linked account is not active.') }] });

    const expiredDocument = serviceFor();
    (expiredDocument.employeeDocModel.find as any).mockReturnValue(query([{ employeeProfileId: EMPLOYEE }]));
    await expect(expiredDocument.service.getManualAssignmentOptions(PICKUP, USER, 'ADMIN')).resolves.toMatchObject({ employees: [{ eligible: false, reason: 'A verified employee document has expired.' }] });
  });

  it('uses the pickup location, independent of the admin location selection', async () => {
    const harness = serviceFor('ADMIN', '64b000000000000000000099');
    await expect(harness.service.getManualAssignmentOptions(PICKUP, USER, 'ADMIN')).resolves.toMatchObject({
      employees: [{ divisionId: LOCATION, eligible: true }],
      vehicles: [{ divisionId: LOCATION, eligible: true }],
    });
  });

  it('shows cross-location candidates but marks them ineligible', async () => {
    const harness = serviceFor();
    (harness.employeeProfileModel.find as any).mockReturnValue(query([{ _id: EMPLOYEE, userId: USER,
      employeeCode: 'AK-EMP-TEST-1', fullName: 'Test Picker', designation: 'Collection Executive',
      divisionId: '64b000000000000000000099', status: 'APPROVED', onDuty: true }]));
    await expect(harness.service.getManualAssignmentOptions(PICKUP, USER, 'ADMIN')).resolves.toMatchObject({
      employees: [{ eligible: false, reason: expect.stringContaining('different Service Location') }],
    });
  });

  it('does not expose candidate options for an already assigned or non-schedulable pickup', async () => {
    const harness = serviceFor();
    (harness.pickupModel.findById as any).mockReturnValue(query({ divisionId: LOCATION, status: 'ASSIGNED', assignment: { employeeProfileId: EMPLOYEE } }));
    await expect(harness.service.getManualAssignmentOptions(PICKUP, USER, 'ADMIN')).rejects.toThrow(/only for an unassigned/);
    expect(harness.employeeProfileModel.find).not.toHaveBeenCalled();
  });

  it('keeps Super Admin candidate visibility while applying pickup-location eligibility', async () => {
    const harness = serviceFor('SUPER_ADMIN', '64b000000000000000000099');
    await expect(harness.service.getManualAssignmentOptions(PICKUP, USER, 'SUPER_ADMIN')).resolves.toMatchObject({
      employees: [{ divisionId: LOCATION }],
      vehicles: [{ divisionId: LOCATION }],
    });
  });
});
