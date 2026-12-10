import { describe, expect, it, vi } from 'vitest';
import { validate } from 'class-validator';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PickupSize, RequestPickupDto } from '../src/modules/pickups/dto/pickup.dto.js';
import { PickupsController } from '../src/modules/pickups/pickups.controller.js';
import { AdminCustomersController } from '../src/modules/customers/admin-customers.controller.js';

describe('Phase 2 read-only foundation', () => {
  it('fails closed without transaction support before calling work', async () => {
    const runner = new TransactionRunner({ client: { topology: { description: { type: 'Single' } } } } as any);
    const work = vi.fn();
    await expect(runner.runInTransaction(work)).rejects.toThrow('requires a transaction-capable database');
    expect(work).not.toHaveBeenCalled();
  });
  it('fails closed if a transaction session cannot be created', async () => {
    const runner = new TransactionRunner({ client: { topology: { description: { type: 'ReplicaSetWithPrimary' } } }, startSession: vi.fn().mockRejectedValue(new Error('unavailable')) } as any);
    const work = vi.fn();
    await expect(runner.runInTransaction(work)).rejects.toThrow('Unable to start a database transaction');
    expect(work).not.toHaveBeenCalled();
  });
  it('accepts requests with omitted pickup size and valid sizes but rejects invalid sizes', async () => {
    const dto = Object.assign(new RequestPickupDto(), { addressId: 'a', scheduledDate: '2026-12-01', timeSlotId: 'b', estimatedWeightRangeId: '507f1f77bcf86cd799439011', estimatedWeightRangeRevision: 1, categoryIds: ['d'], settlementPreference: 'CASH' });
    expect(await validate(dto)).toHaveLength(0);
    dto.pickupSize = PickupSize.SMALL;
    expect(await validate(dto)).toHaveLength(0);
    (dto as any).pickupSize = 'TRUCK';
    expect((await validate(dto)).some((error) => error.property === 'pickupSize')).toBe(true);
  });
  it('validates filters before forwarding a paginated search', async () => {
    const searchAdminPickups = vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 20 });
    const controller = new PickupsController({ searchAdminPickups } as any);
    await expect(controller.searchAdminPickups(undefined, 'NOT_A_STATUS')).rejects.toThrow();
    await expect(controller.searchAdminPickups(undefined, undefined, undefined, undefined, '-1')).rejects.toThrow();
    await controller.searchAdminPickups(' AK ', undefined, undefined, 'SMALL', '1', '20');
    expect(searchAdminPickups).toHaveBeenCalledWith({ q: 'AK', status: undefined, date: undefined, pickupSize: 'SMALL', page: 1, limit: 20 });
  });
  it('rejects invalid customer history filters before reading records', async () => {
    const users = { exists: vi.fn() };
    const controller = new AdminCustomersController(users as any, {} as any, {} as any, {} as any);
    const id = '507f1f77bcf86cd799439011';
    await expect(controller.history(id, '0')).rejects.toThrow('Invalid pagination');
    await expect(controller.history(id, '1', '10', 'UNKNOWN')).rejects.toThrow('Invalid pickup status');
    await expect(controller.history('bad-id')).rejects.toThrow('Customer not found');
    expect(users.exists).not.toHaveBeenCalled();
  });
  it('paginates customer history using the supplied filters', async () => {
    const chain: any = {};
    for (const method of ['select', 'sort', 'skip', 'limit']) chain[method] = vi.fn().mockReturnValue(chain);
    chain.lean = vi.fn().mockResolvedValue([]);
    const pickups = { find: vi.fn().mockReturnValue(chain), countDocuments: vi.fn().mockResolvedValue(21) };
    const controller = new AdminCustomersController({ exists: vi.fn().mockResolvedValue(true) } as any, {} as any, {} as any, pickups as any);
    const id = '507f1f77bcf86cd799439011';
    expect(await controller.history(id, '2', '10', 'COMPLETED', '2026-11-15')).toEqual({ items: [], total: 21, page: 2, limit: 10 });
    expect(pickups.find).toHaveBeenCalledWith({ customerId: id, status: 'COMPLETED', scheduledDate: '2026-11-15' });
    expect(chain.skip).toHaveBeenCalledWith(10);
  });
});
