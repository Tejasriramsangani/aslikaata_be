import { describe, it, expect, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
const id = (n: number) => n.toString(16).padStart(24, '0');
describe('Cross-role pickup fields and preparation audit', () => {
  const fixture = () => ({ _id: id(1), pickupCode: 'AK-ISOLATED', customerId: id(2), pickupSize: 'LARGE', scheduledDate: '2026-11-24', status: 'ASSIGNED',
    categories: [{ _id: id(3), name: 'Metal' }], estimatedWeightSnapshot: { displayLabel: '50–100 kg', minGrams: 50000, maxGrams: 100000 },
    timeSlotSnapshot: { startTime: '11:00', endTime: '13:00', displayLabel: '11 AM–1 PM' },
    addressSnapshot: { houseNumber: '21', line1: 'Test street', city: 'Vijayawada', pincode: '520010', landmark: 'Test landmark', location: { coordinates: [80.6,16.5] } },
    assignment: { employeeProfileId: id(4), employeeName: 'Test employee', vehicleType: 'AUTO', vehicleNumber: 'TEST' },
    preparation: { tools: ['Cutting Tools','Ladder'], remarks: 'Scrap is on the second floor. Please bring cutting tools.' }, photos: [], save: vi.fn() });
  it('returns matching shared fields to authorized roles and rejects other owners/assignees', async () => {
    const record = fixture(), service = Object.create(PickupsService.prototype);
    service.pickupModel = { findById: async () => record };
    service.employeeProfileModel = {
      findOne: async ({ userId }: any) => ({ _id: userId === id(5) ? id(4) : id(9) }),
      findById: () => ({ select: async () => ({ userId: id(5), profilePhotoUrl: null, employeeCode: 'AK-0004', fullName: 'Test employee', status: 'APPROVED' }) }),
    };
    const customer = await service.getPickupById(id(1), { userId: id(2), roles: [UserRole.CUSTOMER] });
    const employee = await service.getPickupById(id(1), { userId: id(5), roles: [UserRole.EMPLOYEE] });
    const admin = await service.getPickupById(id(1), { userId: id(6), roles: [UserRole.ADMIN], staffRole: StaffRole.DISPATCHER });
    for (const key of ['_id','pickupCode','customerId','pickupSize','scheduledDate','categories','estimatedWeightSnapshot','timeSlotSnapshot','addressSnapshot','preparation','status']) {
      expect(employee[key]).toEqual(customer[key]); expect(admin[key]).toEqual(customer[key]);
    }
    expect(customer.assignment).toEqual({
      employeeName: 'Test employee',
      employeeCode: 'AK-0004',
      employeeVerified: true,
      employeePhotoUrl: null,
      employeePhone: null,
    });
    expect(customer.assignment).not.toHaveProperty('employeeProfileId');
    expect(customer.assignment).not.toHaveProperty('vehicleNumber');
    expect(customer.assignment).not.toHaveProperty('vehicleType');
    expect(employee.assignment).toMatchObject({ employeeProfileId: id(4), vehicleNumber: 'TEST', vehicleType: 'AUTO' });
    expect(admin.assignment).toMatchObject(employee.assignment);
    expect(customer.assignment.employeePhotoUrl).toBeNull();
    await expect(service.getPickupById(id(1), { userId: id(8), roles: [UserRole.CUSTOMER] })).rejects.toThrow('do not own');
    await expect(service.getPickupById(id(1), { userId: id(8), roles: [UserRole.EMPLOYEE] })).rejects.toThrow('not assigned');
  });
  it('writes instruction audit and pickup save in the same transaction', async () => {
    const record=fixture(), session={},service=Object.create(PickupsService.prototype);
    service.pickupModel={findOne:()=>({session:async()=>record})};
    service.transactionRunner={runInTransaction:async (fn:any)=>fn(session)};
    service.pickupEventModel={create:vi.fn()};
    await service.updatePreparation(id(1),id(2),{tools:['Cutting Tools'],remarks:''});
    expect(record.save).toHaveBeenCalledWith({session});
    expect(service.pickupEventModel.create).toHaveBeenCalledWith([expect.objectContaining({pickupId:id(1),eventType:'PREPARATION_UPDATED',payload:expect.objectContaining({after:{tools:['Cutting Tools'],remarks:''}})})],{session, ordered:true});
  });
});
