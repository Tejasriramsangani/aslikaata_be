import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ProductAnalyticsAccessGuard } from '../src/modules/catalog/product-analytics-access.guard.js';
import { IdentityService } from '../src/modules/identity/identity.service.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';

const userId = new Types.ObjectId().toString();
const credentialId = new Types.ObjectId().toString();
const locationId = new Types.ObjectId().toString();

function guardHarness(role: string, granted: boolean, overrides: { active?: boolean; locationActive?: boolean } = {}) {
  const credential = { role, productAnalyticsRead: granted, divisionId: locationId };
  const guard = new ProductAnalyticsAccessGuard(
    { findOne: () => ({ select: () => ({ lean: async () => credential }) }) } as any,
    { exists: vi.fn(async () => overrides.active !== false) } as any,
    { exists: vi.fn(async () => overrides.locationActive !== false) } as any,
  );
  const context = { switchToHttp: () => ({ getRequest: () => ({ user: { userId, staffRole: role, roles: ['ADMIN'] } }) }) } as any;
  return { guard, context };
}

describe('Product analytics access guard', () => {
  it('allows Super Admin and checks live permission for a granted Admin/Accountant', async () => {
    const superAdmin = guardHarness(StaffRole.SUPER_ADMIN, false);
    await expect(superAdmin.guard.canActivate(superAdmin.context)).resolves.toBe(true);
    for (const role of [StaffRole.ADMIN, StaffRole.ACCOUNTANT]) {
      const granted = guardHarness(role, true);
      await expect(granted.guard.canActivate(granted.context)).resolves.toBe(true);
      const revoked = guardHarness(role, false);
      await expect(revoked.guard.canActivate(revoked.context)).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('denies other staff roles, inactive accounts and inactive locations', async () => {
    for (const role of [StaffRole.YARD_MANAGER, StaffRole.DISPATCHER]) {
      const access = guardHarness(role, true);
      await expect(access.guard.canActivate(access.context)).rejects.toBeInstanceOf(ForbiddenException);
    }
    const disabled = guardHarness(StaffRole.ADMIN, true, { active: false });
    await expect(disabled.guard.canActivate(disabled.context)).rejects.toBeInstanceOf(ForbiddenException);
    const inactiveLocation = guardHarness(StaffRole.ACCOUNTANT, true, { locationActive: false });
    await expect(inactiveLocation.guard.canActivate(inactiveLocation.context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('Product analytics permission transaction', () => {
  function serviceHarness(auditFailure = false, credentialFailure = false) {
    const session = { marker: 'same-session' };
    const savedCredential = {
      _id: new Types.ObjectId(credentialId), userId: new Types.ObjectId(userId), role: StaffRole.ADMIN,
      divisionId: new Types.ObjectId(locationId), productAnalyticsRead: false,
      save: vi.fn(async (options: { session: unknown }) => { expect(options.session).toBe(session); if (credentialFailure) throw new Error('credential write failed'); }),
    };
    const credentialQuery = { session: vi.fn(() => Promise.resolve(savedCredential)) };
    const service: any = Object.create(IdentityService.prototype);
    service.adminModel = { findById: vi.fn(() => credentialQuery) };
    service.divisionModel = { exists: vi.fn(() => ({ session: vi.fn(async () => ({ _id: locationId })) })) };
    service.auditLogModel = { create: vi.fn(async (_docs: unknown[], options: { session: unknown }) => { expect(options.session).toBe(session); if (auditFailure) throw new Error('audit write failed'); }) };
    service.transactionRunner = { runInTransaction: vi.fn(async (work: (session: unknown) => unknown) => {
      const before = { productAnalyticsRead: savedCredential.productAnalyticsRead, divisionId: savedCredential.divisionId };
      try { return await work(session); }
      catch (error) { savedCredential.productAnalyticsRead = before.productAnalyticsRead; savedCredential.divisionId = before.divisionId; throw error; }
    }) };
    return { service, savedCredential, session };
  }

  it('writes the grant and audit with one session and complete before/after metadata', async () => {
    const { service, savedCredential, session } = serviceHarness();
    await expect(service.setProductAnalyticsAccess(credentialId, true, undefined, userId)).resolves.toMatchObject({ productAnalyticsRead: true, serviceLocationId: locationId });
    expect(savedCredential.save).toHaveBeenCalledWith({ session });
    const [audit, options] = service.auditLogModel.create.mock.calls[0];
    expect(options.session).toBe(session);
    expect(audit[0]).toMatchObject({ actorId: userId, actorRole: 'SUPER_ADMIN', resourceId: credentialId, metadata: { targetRole: StaffRole.ADMIN, before: { productAnalyticsRead: false, serviceLocationId: locationId }, after: { productAnalyticsRead: true, serviceLocationId: locationId } } });
  });

  it('rejects on audit or credential failure so the transaction runner can roll back', async () => {
    const auditFailure = serviceHarness(true);
    await expect(auditFailure.service.setProductAnalyticsAccess(credentialId, true, undefined, userId)).rejects.toThrow('audit write failed');
    expect(auditFailure.savedCredential.productAnalyticsRead).toBe(false);
    const credentialFailure = serviceHarness(false, true);
    await expect(credentialFailure.service.setProductAnalyticsAccess(credentialId, true, undefined, userId)).rejects.toThrow('credential write failed');
    expect(credentialFailure.service.auditLogModel.create).not.toHaveBeenCalled();
  });
});
