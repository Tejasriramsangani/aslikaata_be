import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';

function makeService(overrides: {
  pickup?: Record<string, unknown>;
  modifiedCount?: number;
} = {}) {
  const pickup = overrides.pickup ?? {
    _id: 'pickup-1',
    status: PickupStatus.IN_PROGRESS,
    assignment: { employeeProfileId: 'emp-1' },
    purchaseDraftLines: [],
  };
  const pickupModel = {
    findById: vi.fn().mockResolvedValue(pickup),
    updateOne: vi.fn().mockResolvedValue({ modifiedCount: overrides.modifiedCount ?? 1 }),
  };
  const employeeProfileModel = {
    findOne: vi.fn().mockResolvedValue({ _id: 'emp-1', userId: 'user-1' }),
  };
  const catalogService = {
    listProducts: vi.fn().mockResolvedValue([
      { _id: 'prod-1', name: 'Copper', isActive: true },
      { _id: 'prod-2', name: 'Paper', isActive: true },
    ]),
  };
  const service = new PickupsService(
    pickupModel as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  (service as unknown as Record<string, unknown>).employeeProfileModel = employeeProfileModel;
  (service as unknown as Record<string, unknown>).catalogService = catalogService;
  return { service, pickupModel };
}

describe('PickupsService.createDraftPurchaseLinesBatch', () => {
  it('creates multiple purchase lines in a single atomic $push $each update', async () => {
    const { service, pickupModel } = makeService();
    const res = await service.createDraftPurchaseLinesBatch('pickup-1', 'user-1', [
      { productId: 'prod-1', idempotencyKey: 'key-1' },
      { productId: 'prod-2', idempotencyKey: 'key-2' },
    ]);
    expect(res.items).toHaveLength(2);
    expect(res.items[0].lineItemId).toBeTruthy();
    expect(res.items[1].lineItemId).toBeTruthy();
    expect(pickupModel.updateOne).toHaveBeenCalledTimes(1);
  });

  it('reuses existing lines on idempotent retry without writing again', async () => {
    const { service, pickupModel } = makeService({
      pickup: {
        _id: 'pickup-1',
        status: PickupStatus.IN_PROGRESS,
        assignment: { employeeProfileId: 'emp-1' },
        purchaseDraftLines: [
          { lineItemId: 'line-existing', productId: 'prod-1', idempotencyKey: 'key-1', customerRequested: false, createdAt: new Date(), removedAt: null },
        ],
      },
    });
    const res = await service.createDraftPurchaseLinesBatch('pickup-1', 'user-1', [
      { productId: 'prod-1', idempotencyKey: 'key-1' },
    ]);
    expect(res.items[0].lineItemId).toBe('line-existing');
    expect(pickupModel.updateOne).not.toHaveBeenCalled();
  });

  it('rejects batch size > 50 and customer-confirmed pickups', async () => {
    const { service } = makeService({
      pickup: { _id: 'pickup-1', status: PickupStatus.CUSTOMER_CONFIRMED, assignment: { employeeProfileId: 'emp-1' }, purchaseDraftLines: [] },
    });
    await expect(
      service.createDraftPurchaseLinesBatch('pickup-1', 'user-1', [{ productId: 'prod-1', idempotencyKey: 'k1' }]),
    ).rejects.toThrow(BadRequestException);

    const tooMany = Array.from({ length: 51 }, (_, i) => ({ productId: 'prod-1', idempotencyKey: `k-${i}` }));
    await expect(service.createDraftPurchaseLinesBatch('pickup-1', 'user-1', tooMany)).rejects.toThrow(BadRequestException);
  });

  it('throws ConflictException when atomic update fails due to concurrent status change', async () => {
    const { service } = makeService({ modifiedCount: 0 });
    await expect(
      service.createDraftPurchaseLinesBatch('pickup-1', 'user-1', [{ productId: 'prod-1', idempotencyKey: 'k1' }]),
    ).rejects.toThrow(ConflictException);
  });
});
