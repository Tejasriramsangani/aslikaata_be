import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CustomersService } from '../src/modules/customers/customers.service.js';
import { vi } from 'vitest';

describe('Customer payment preference', () => {
  const profile = { preferredPaymentMethod: 'CASH', preferredUpiId: null };
  const profileModel = {
    findOne: vi.fn(() => ({ select: () => ({ lean: async () => profile }) })),
    findOneAndUpdate: vi.fn(async (_filter, update) => ({
      preferredPaymentMethod: update.$set.preferredPaymentMethod,
      preferredUpiId: update.$set.preferredUpiId,
    })),
  };
  const service = new CustomersService(profileModel as any, {} as any);

  beforeEach(() => vi.clearAllMocks());

  it('defaults to cash and reads only the signed-in customer profile', async () => {
    expect(await service.getPaymentPreference('customer-a')).toEqual({ method: 'CASH', upiId: null });
    expect(profileModel.findOne).toHaveBeenCalledWith({ userId: 'customer-a' });
  });

  it('requires a valid UPI ID before any write', async () => {
    await expect(service.savePaymentPreference('customer-a', { method: 'UPI', upiId: '' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.savePaymentPreference('customer-a', { method: 'UPI', upiId: 'not-an-id' })).rejects.toBeInstanceOf(BadRequestException);
    expect(profileModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('persists the UPI preference and clears UPI ID for cash', async () => {
    expect(await service.savePaymentPreference('customer-a', { method: 'UPI', upiId: ' name@upi ' })).toEqual({ method: 'UPI', upiId: 'name@upi' });
    expect(profileModel.findOneAndUpdate).toHaveBeenCalledWith({ userId: 'customer-a' },
      { $set: { preferredPaymentMethod: 'UPI', preferredUpiId: 'name@upi' } }, expect.objectContaining({ upsert: false }));
    expect(await service.savePaymentPreference('customer-a', { method: 'CASH' })).toEqual({ method: 'CASH', upiId: null });
  });

  it('rejects a new donation preference while retaining historical reads', async () => {
    profile.preferredPaymentMethod = 'DONATE';
    expect(await service.getPaymentPreference('customer-a')).toEqual({ method: 'DONATE', upiId: null });
    profile.preferredPaymentMethod = 'CASH';
    await expect(service.savePaymentPreference('customer-a', { method: 'DONATE' } as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(profileModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('does not create a new customer profile when none exists', async () => {
    profileModel.findOneAndUpdate.mockResolvedValueOnce(null as never);
    await expect(service.savePaymentPreference('missing', { method: 'CASH' })).rejects.toBeInstanceOf(NotFoundException);
  });
});
