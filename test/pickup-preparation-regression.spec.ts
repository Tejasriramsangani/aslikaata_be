import { describe, it, expect, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { operationalPickupView } from '../src/modules/pickups/admin-pickup-projection.js';

describe('Customer preparation persistence and operational projection', () => {
  it('saves and clears requirements and remarks for the same owned pickup', async () => {
    const record: any = { _id: '640000000000000000000001', pickupCode: 'AK-1', customerId: 'customer-1', status: 'SCHEDULED', preparation: { tools: ['Ladder'], remarks: 'Old note' }, photos: [], save: vi.fn(async () => undefined) };
    const model = { findOne: vi.fn(async () => record) };
    const service = Object.create(PickupsService.prototype);
    service.pickupModel = model;
    await service.updatePreparation('640000000000000000000001', 'customer-1', { tools: ['Cutting Tools', 'Ladder'], remarks: 'Bring tools' });
    expect(model.findOne).toHaveBeenCalledWith({ _id: '640000000000000000000001', customerId: 'customer-1' });
    expect(operationalPickupView(record).preparation).toEqual({ tools: ['Cutting Tools', 'Ladder'], remarks: 'Bring tools' });
    await service.updatePreparation('640000000000000000000001', 'customer-1', { tools: [], remarks: '' });
    expect(record.preparation).toEqual({ tools: [], remarks: '' });
    expect(record.save).toHaveBeenCalledTimes(2);
  });
  it('preserves preparation when omitted and handles legacy records', async () => {
    const record: any = { status: 'SCHEDULED', photos: [], save: vi.fn() };
    const service = Object.create(PickupsService.prototype);
    service.pickupModel = { findOne: async () => record };
    await service.updatePreparation('640000000000000000000001', 'customer', {});
    expect(record.preparation).toEqual({ tools: [], remarks: '' });
  });
  it.each([{ tools: ['Unknown'] }, { remarks: 'x'.repeat(301) }])('rejects invalid instructions before persistence', async dto => {
    const service = Object.create(PickupsService.prototype); service.pickupModel = { findOne: vi.fn() };
    await expect(service.updatePreparation('640000000000000000000001', 'customer', dto)).rejects.toThrow();
    expect(service.pickupModel.findOne).not.toHaveBeenCalled();
  });
  it('rejects invalid IDs and updates after completion', async () => {
    const service = Object.create(PickupsService.prototype); const save = vi.fn();
    service.pickupModel = { findOne: async () => ({ status: 'COMPLETED', save }) };
    await expect(service.updatePreparation('bad', 'customer', {})).rejects.toThrow('Invalid pickup ID');
    await expect(service.updatePreparation('640000000000000000000001', 'customer', {})).rejects.toThrow('no longer');
    expect(save).not.toHaveBeenCalled();
  });
  it('rejects a pickup not owned by the customer', async () => {
    const service = Object.create(PickupsService.prototype);
    service.pickupModel = { findOne: async () => null };
    await expect(service.updatePreparation('640000000000000000000002', 'customer', { remarks: 'change' })).rejects.toThrow('Pickup not found');
  });
});
