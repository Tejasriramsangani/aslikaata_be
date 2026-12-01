import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ROLES_KEY, UserRole } from '../src/common/decorators/roles.decorator.js';
import { STAFF_ACCESS_KEY, StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { AdminCashReconciliationController, EmployeeCashReconciliationController } from '../src/modules/operations/cash-reconciliation.controller.js';
import { CashDiscrepancyCorrectionDto, CashDiscrepancyPolicyDto } from '../src/modules/operations/dto/cash-reconciliation.dto.js';
import type { CashReconciliationService } from '../src/modules/operations/cash-reconciliation.service.js';

describe('P7.4 controller contracts', () => {
  it('requires employee authentication for own counts and Accountant write permission for correction', () => {
    expect(Reflect.getMetadata(ROLES_KEY, EmployeeCashReconciliationController)).toEqual([UserRole.EMPLOYEE]);
    expect(Reflect.getMetadata(ROLES_KEY, AdminCashReconciliationController)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(STAFF_ACCESS_KEY, AdminCashReconciliationController.prototype.correct))
      .toEqual({ write: [StaffRole.ACCOUNTANT] });
    expect(Reflect.getMetadata(STAFF_ACCESS_KEY, AdminCashReconciliationController.prototype.approvePolicy))
      .toBeUndefined();
  });
  it('passes authenticated identity to the service and never accepts a correction amount from the body', async () => {
    const correctDiscrepancy = vi.fn().mockResolvedValue({ id: 'correction' });
    const submitOwnCount = vi.fn().mockResolvedValue({ id: 'count' });
    const service = { correctDiscrepancy, submitOwnCount } as unknown as CashReconciliationService;
    const admin = new AdminCashReconciliationController(service);
    const employee = new EmployeeCashReconciliationController(service);
    const correction = { idempotencyKey: 'key-1', reason: 'Documented variance', evidenceReference: 'case-1' };
    await admin.correct({ userId: 'accountant-1', roles: ['ADMIN'], staffRole: 'ACCOUNTANT' }, 'count-1', correction);
    expect(correctDiscrepancy).toHaveBeenCalledWith({ userId: 'accountant-1', staffRole: 'ACCOUNTANT' },
      'count-1', correction);
    await employee.submit({ userId: 'employee-1', roles: ['EMPLOYEE'] },
      { businessDate: '2026-11-26', countedPaise: 0, idempotencyKey: 'count-key' });
    expect(submitOwnCount).toHaveBeenCalledWith({ userId: 'employee-1' },
      { businessDate: '2026-11-26', countedPaise: 0, idempotencyKey: 'count-key' });
  });
  it('rejects malformed policy and correction DTOs at the validation boundary', async () => {
    const policy = plainToInstance(CashDiscrepancyPolicyDto, { divisionId: 'wrong', effectiveAt: 'invalid',
      approvalReason: 'x', treatments: [{ kind: 'OTHER', debitAccountCode: 'bad code',
        creditAccountCode: 'CASH', correctionRole: 'EMPLOYEE' }] });
    expect((await validate(policy)).length).toBeGreaterThan(0);
    const correction = plainToInstance(CashDiscrepancyCorrectionDto, { idempotencyKey: 4,
      reason: 5, evidenceReference: 6, amountPaise: 10_000 });
    const errors = await validate(correction, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.map(error => error.property)).toContain('amountPaise');
  });
});
