import { describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { PickupItemSchema } from '../src/modules/pickups/schemas/pickup.schema.js';

const pickupId = '000000000000000000000001';
const employeeUserId = '000000000000000000000009';
const employeeProfileId = '000000000000000000000003';
const productId = '000000000000000000000011';

function setup() {
  const record: any = {
    _id: pickupId, __v: 0, status: PickupStatus.IN_PROGRESS, requestedProducts: [productId],
    assignment: { employeeProfileId }, items: [], purchaseDraftLines: [], save: vi.fn(async () => record),
  };
  const service = Object.assign(Object.create(PickupsService.prototype), {
    employeeProfileModel: { findOne: vi.fn(async () => ({ _id: employeeProfileId })) },
    pickupModel: {
      findById: vi.fn(async () => record),
      updateOne: vi.fn(async (_filter: any, update: any) => {
        if (_filter.__v !== undefined && _filter.__v !== record.__v) return { modifiedCount: 0 };
        if (update.$set?.['purchaseDraftLines.$.removedAt']) {
          const line = record.purchaseDraftLines.find((candidate: any) => candidate.lineItemId === _filter.purchaseDraftLines.$elemMatch.lineItemId && !candidate.removedAt);
          if (!line || record.status !== _filter.status || String(record.assignment.employeeProfileId) !== _filter['assignment.employeeProfileId']) return { modifiedCount: 0 };
          line.removedAt = update.$set['purchaseDraftLines.$.removedAt'];
          if (update.$inc?.__v) record.__v += update.$inc.__v;
          return { modifiedCount: 1 };
        }
        const candidate = update.$push.purchaseDraftLines;
        if (record.purchaseDraftLines.some((line: any) => line.idempotencyKey === candidate.idempotencyKey)) return { modifiedCount: 0 };
        record.purchaseDraftLines.push(candidate);
        if (update.$inc?.__v) record.__v += update.$inc.__v;
        return { modifiedCount: 1 };
      }),
    },
    catalogService: { listProducts: vi.fn(async () => [{ _id: productId, name: 'Iron' }]) },
  }) as PickupsService;
  return { service, record };
}

describe('server-owned draft purchase lines', () => {
  it('initializes requested products before capture and keeps IDs after repeated retrieval', async () => {
    const { service, record } = setup();
    const first = await service.getDraftPurchaseLines(pickupId, employeeUserId);
    const second = await service.getDraftPurchaseLines(pickupId, employeeUserId);
    expect(first).toHaveLength(1);
    expect(first[0].lineItemId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(second[0].lineItemId).toBe(first[0].lineItemId);
    expect(record.purchaseDraftLines[0]).toMatchObject({ productId, customerRequested: true, createdByEmployeeUserId: employeeUserId });
  });

  it('creates employee-added lines and returns the same server ID for retries', async () => {
    const { service, record } = setup();
    const input = { productId, idempotencyKey: 'capture-attempt-1' };
    const first = await service.createDraftPurchaseLine(pickupId, employeeUserId, input);
    const retry = await service.createDraftPurchaseLine(pickupId, employeeUserId, input);
    expect(first.lineItemId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(retry.lineItemId).toBe(first.lineItemId);
    expect(record.purchaseDraftLines).toHaveLength(1);
  });

  it('allows multiple legitimate entries for the same product with distinct request keys and line IDs', async () => {
    const { service, record } = setup();
    const first = await service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'bag-1' });
    const second = await service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'bag-2' });
    expect(first.lineItemId).not.toBe(second.lineItemId);
    expect(record.purchaseDraftLines).toHaveLength(2);
  });

  it('does not synthesize line IDs when hydrating historical finalized purchase items', () => {
    expect(PickupItemSchema.path('lineItemId')?.getDefault()).toBeUndefined();
  });

  it('rejects an idempotency key reused for another product', async () => {
    const { service } = setup();
    await service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'same-key' });
    await expect(service.createDraftPurchaseLine(pickupId, employeeUserId, {
      productId: '000000000000000000000012', idempotencyKey: 'same-key',
    })).rejects.toThrow(/another product/i);
  });

  it('rejects unassigned employees, inactive products and wrong lifecycle states', async () => {
    const { service, record } = setup();
    service.employeeProfileModel.findOne.mockResolvedValueOnce({ _id: '000000000000000000000004' } as any);
    await expect(service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'unauthorized' })).rejects.toThrow(/assigned employee/i);
    service.catalogService.listProducts.mockResolvedValueOnce([] as any);
    await expect(service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'inactive' })).rejects.toThrow(/inactive or unavailable/i);
    record.status = PickupStatus.CUSTOMER_CONFIRMED;
    await expect(service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'late' })).rejects.toThrow(/active collection/i);
  });

  it('rejects cross-pickup access instead of allocating a line under another pickup', async () => {
    const { service } = setup();
    service.pickupModel.findById.mockResolvedValueOnce(null as any);
    await expect(service.createDraftPurchaseLine('000000000000000000000099', employeeUserId, {
      productId, idempotencyKey: 'cross-pickup',
    })).rejects.toThrow(/pickup not found/i);
  });

  it('uses atomic conditional insertion so concurrent retries leave one active line', async () => {
    const { service, record } = setup();
    const input = { productId, idempotencyKey: 'concurrent-request' };
    const [a, b] = await Promise.all([
      service.createDraftPurchaseLine(pickupId, employeeUserId, input),
      service.createDraftPurchaseLine(pickupId, employeeUserId, input),
    ]);
    expect(a.lineItemId).toBe(b.lineItemId);
    expect(record.purchaseDraftLines).toHaveLength(1);
  });

  it('soft-removes only active employee-added lines and keeps requested/removed identities unavailable', async () => {
    const { service } = setup();
    const line = await service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'remove-me' });
    const removed = await service.removeDraftPurchaseLine(pickupId, employeeUserId, line.lineItemId);
    expect(removed.removedAt).toBeInstanceOf(Date);
    expect((service as any).pickupModel.updateOne.mock.calls.at(-1)[0].__v).toBe(1);
    await expect(service.createDraftPurchaseLine(pickupId, employeeUserId, { productId, idempotencyKey: 'remove-me' })).rejects.toThrow(/removed/i);
    const requested = await service.getDraftPurchaseLines(pickupId, employeeUserId);
    const requestedRemoved = await service.removeDraftPurchaseLine(pickupId, employeeUserId, requested.find((candidate) => candidate.customerRequested)!.lineItemId);
    expect(requestedRemoved.removedAt).toBeInstanceOf(Date);
  });
});
