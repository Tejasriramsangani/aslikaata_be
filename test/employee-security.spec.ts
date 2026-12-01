import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { STAFF_ACCESS_KEY, StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { ROLES_KEY, UserRole } from '../src/common/decorators/roles.decorator.js';
import { EmployeesController } from '../src/modules/employees/employees.controller.js';
import { EmployeesService } from '../src/modules/employees/employees.service.js';

describe('Employee Management authorization and data minimization', () => {
  it('keeps reporting routes Admin-only with explicit workforce read roles', () => {
    const handlers = [
      EmployeesController.prototype.employeeDirectory,
      EmployeesController.prototype.employeeOverview,
      EmployeesController.prototype.employeePerformance,
      EmployeesController.prototype.employeePickups,
      EmployeesController.prototype.employeeActivity,
      EmployeesController.prototype.employeeAssignments,
    ];
    for (const handler of handlers) {
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
      expect(Reflect.getMetadata(STAFF_ACCESS_KEY, handler)?.read).toEqual([
        ...(handler === EmployeesController.prototype.employeeDirectory ? [StaffRole.ADMIN] : []),
        StaffRole.YARD_MANAGER,
        StaffRole.DISPATCHER,
        StaffRole.ACCOUNTANT,
      ]);
    }
  });

  it('keeps HR document and account-status operations Super Admin-only by default', () => {
    const handlers = [
      EmployeesController.prototype.listPendingKyc,
      EmployeesController.prototype.getEmployeeDocuments,
      EmployeesController.prototype.reviewDocument,
      EmployeesController.prototype.approveEmployee,
      EmployeesController.prototype.setStatus,
    ];
    for (const handler of handlers) {
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
      expect(Reflect.getMetadata(STAFF_ACCESS_KEY, handler)).toBeUndefined();
    }
  });

  it('does not expose HR profile fields through the operational employee selector', async () => {
    const profile = {
      _id: 'profile-1', userId: 'user-1', employeeCode: 'EMP-001', fullName: 'Employee One',
      status: 'APPROVED', onDuty: true, vehicleType: 'THREE_WHEELER', vehicleNumber: 'AK-01',
      dateOfBirth: new Date('1990-01-01'), gender: 'OTHER', suspendedReason: 'sensitive',
    };
    const service: any = Object.create(EmployeesService.prototype);
    service.profileModel = { find: vi.fn(() => ({ sort: vi.fn(async () => [profile]) })) };
    service.userModel = { find: vi.fn(() => ({ select: vi.fn(async () => [{ _id: 'user-1', mobile: '9999999999' }]) })) };
    service.sessionModel = { distinct: vi.fn(async () => []) };
    service.pickupModel = { find: vi.fn(() => ({ select: vi.fn(() => ({ lean: vi.fn(async () => []) })) })) };

    const [result] = await service.listAllEmployees('APPROVED');

    expect(result).toMatchObject({ employeeCode: 'EMP-001', fullName: 'Employee One', mobile: '9999999999' });
    expect(result).not.toHaveProperty('userId');
    expect(result).not.toHaveProperty('dateOfBirth');
    expect(result).not.toHaveProperty('gender');
    expect(result).not.toHaveProperty('suspendedReason');
  });
});
