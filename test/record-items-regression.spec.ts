import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { PickupsService } from '../src/modules/pickups/pickups.service';

describe('PickupsService.recordItems & startPickup regression', () => {
  it('startPickup returns idempotently when pickup is already IN_PROGRESS for the assigned employee', async () => {
    const employeeId = new Types.ObjectId().toString();
    const pickupId = new Types.ObjectId().toString();
    const transitionMock = vi.fn();

    const pickupDoc: any = {
      _id: pickupId,
      status: 'IN_PROGRESS',
      assignment: { employeeProfileId: employeeId },
    };

    const findByIdMock = vi.fn(() => ({
      then: (resolve: any, reject: any) => Promise.resolve(pickupDoc).then(resolve, reject),
      session: () => Promise.resolve(pickupDoc),
    }));

    const service = new PickupsService(
      { findById: findByIdMock } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findOne: vi.fn(async () => ({ _id: employeeId, fullName: 'Test Employee' })) } as any,
      {} as any,
      {} as any,
      { transition: transitionMock } as any,
      {} as any,
    );

    const result = await service.startPickup(pickupId, 'user-1');
    expect(result).toBe(pickupDoc);
    expect(transitionMock).not.toHaveBeenCalled();
  });

  it('recordItems does NOT return early on IN_PROGRESS; it validates evidence, computes pricing, and transitions to SUMMARY_READY', async () => {
    const employeeId = new Types.ObjectId().toString();
    const pickupId = new Types.ObjectId().toString();
    const productId = new Types.ObjectId().toString();
    const lineItemId = 'line-1';
    const evidenceId = 'ev-1';

    const pickupDoc: any = {
      _id: pickupId,
      pickupCode: 'AK-TEST-100',
      status: 'IN_PROGRESS',
      assignment: { employeeProfileId: employeeId },
      purchaseDraftLines: [{ lineItemId, productId, createdByEmployeeUserId: 'user-1', removedAt: null }],
      items: [],
      timestamps: {},
      set: vi.fn(),
      save: vi.fn(async () => pickupDoc),
    };

    const transitionMock = vi.fn(async ({ pickup, toStatus }: any) => {
      pickup.status = toStatus;
      return pickup;
    });
    const listProductsMock = vi.fn(async () => [
      {
        _id: new Types.ObjectId(productId),
        categoryId: new Types.ObjectId(),
        name: 'Copper',
        pricingModel: 'FIXED_PER_KG',
        unit: 'KG',
      },
    ]);
    const getActiveRateMock = vi.fn(async () => ({
      _id: new Types.ObjectId(),
      ratePerKg: 65000, // ₹650/kg
    }));
    const requireEvidenceMock = vi.fn(async () => [
      {
        evidenceId,
        lineItemId,
        productId,
        cloudinaryUrl: 'https://res.cloudinary.com/demo/image/upload/v1/test.jpg',
        uploadedBy: 'user-1',
        uploadedAt: new Date(),
        verificationStatus: 'VERIFIED',
      },
    ]);

    const findByIdMock = vi.fn(() => ({
      then: (resolve: any, reject: any) => Promise.resolve(pickupDoc).then(resolve, reject),
      session: () => Promise.resolve(pickupDoc),
    }));

    const service = new PickupsService(
      { findById: findByIdMock } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findOne: vi.fn(async () => ({ _id: employeeId, fullName: 'Test Employee' })) } as any,
      {} as any,
      { listProducts: listProductsMock, getActiveRateForProduct: getActiveRateMock } as any,
      { transition: transitionMock } as any,
      {} as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { runInTransaction: vi.fn(async (fn: any) => fn({})) } as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { getVerifiedEvidenceForMeasurement: requireEvidenceMock, finalizeEvidenceForMeasurement: requireEvidenceMock } as any,
    );

    const result = await service.recordItems(pickupId, 'user-1', {
      items: [
        {
          lineItemId,
          productId,
          grossWeightGrams: 2000, // 2 kg
          wastageGrams: 0,
          evidenceIds: [evidenceId],
        },
      ],
    } as any);

    expect(listProductsMock).toHaveBeenCalledTimes(1);
    expect(requireEvidenceMock).toHaveBeenCalledTimes(2);
    expect(transitionMock).toHaveBeenCalledWith(
      expect.objectContaining({ toStatus: 'SUMMARY_READY' }),
    );
    expect(result.status).toBe('SUMMARY_READY');
  });
});
