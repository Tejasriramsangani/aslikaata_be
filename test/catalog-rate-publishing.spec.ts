import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

const productId = '000000000000000000000011';
const rateId = '000000000000000000000012';
const actorId = '000000000000000000000013';
function harness(model: 'FIXED_PER_KG' | 'FIXED_PER_PIECE' | 'RANGE_PER_PIECE', current: any = null) {
  const service: any = Object.create(CatalogService.prototype);
  service.productModel = { findById: vi.fn(() => ({ session: async () => ({ _id: productId, categoryId: '000000000000000000000014', subcategoryId: null, pricingModel: model, isActive: true }) })) };
  service.rateModel = { findOne: vi.fn(async () => current), create: vi.fn(async () => [{ _id: { toString: () => rateId } }]) };
  service.auditLogModel = { create: vi.fn(async () => []) };
  service.transactionRunner = { runInTransaction: (work: (session: object) => unknown) => work({ isolated: true }) };
  return service;
}

describe('immutable rate publishing', () => {
  it('publishes a fixed piece rate and audit inside one transaction', async () => {
    const service = harness('FIXED_PER_PIECE');
    await service.publishProductRate({ productId, pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 25000, reason: 'Local review' }, actorId);
    expect(service.rateModel.create).toHaveBeenCalledWith([expect.objectContaining({ pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 25000, ratePerKg: null, changeReason: 'Local review' })], { session: { isolated: true }, ordered: true });
    expect(service.auditLogModel.create).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid range before starting a transaction', async () => {
    const service = harness('RANGE_PER_PIECE');
    await expect(service.publishProductRate({ productId, pricingModel: 'RANGE_PER_PIECE', minimumPerPiece: 40000, maximumPerPiece: 10000, reason: 'Review' }, actorId)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.rateModel.create).not.toHaveBeenCalled();
  });

  it('rejects stale revisions and duplicate submissions', async () => {
    const current = { _id: { toString: () => rateId }, pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 25000, ratePerKg: null, minimumPerPiece: null, maximumPerPiece: null, save: vi.fn() };
    const service = harness('FIXED_PER_PIECE', current);
    await expect(service.publishProductRate({ productId, pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 30000, expectedRateId: '000000000000000000000099', reason: 'Review' }, actorId)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.publishProductRate({ productId, pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 25000, expectedRateId: rateId, reason: 'Review' }, actorId)).rejects.toBeInstanceOf(ConflictException);
    expect(current.save).not.toHaveBeenCalled();
  });

  it('captures the previous revision and measurement unit in a new immutable record', async () => {
    const current = { _id: { toString: () => rateId }, pricingModel: 'RANGE_PER_PIECE',
      ratePerKg: null, indicativeMinPerKgPaise: null, indicativeMaxPerKgPaise: null,
      ratePerPiece: null, minimumPerPiece: 10000, maximumPerPiece: 40000,
      save: vi.fn(async () => undefined) };
    const service = harness('RANGE_PER_PIECE', current);
    await service.publishProductRate({ productId, expectedRateId: rateId, pricingModel: 'RANGE_PER_PIECE',
      minimumPerPiece: 15000, maximumPerPiece: 45000, reason: 'Updated evaluation range' }, actorId, 'SUPER_ADMIN');
    expect(current.save).toHaveBeenCalledOnce();
    expect(service.rateModel.create).toHaveBeenCalledWith([expect.objectContaining({
      previousRateId: rateId, measurementUnit: 'PIECE', actorRoleSnapshot: 'SUPER_ADMIN',
      previousRateSnapshot: { pricingModel: 'RANGE_PER_PIECE', ratePerKg: null, ratePerPiece: null,
        indicativeMinPerKgPaise: null, indicativeMaxPerKgPaise: null, minimumPerPiece: 10000, maximumPerPiece: 40000 },
      indicativeMinPerKgPaise: null, indicativeMaxPerKgPaise: null,
      minimumPerPiece: 15000, maximumPerPiece: 45000,
    })], { session: { isolated: true }, ordered: true });
  });

  it('publishes an indicative KG range without changing the authoritative rate', async () => {
    const service = harness('FIXED_PER_KG');
    await service.publishProductRate({ productId, pricingModel: 'FIXED_PER_KG', ratePerKg: 1400,
      indicativeMinPerKgPaise: 1000, indicativeMaxPerKgPaise: 1800, reason: 'Market estimate' }, actorId);
    expect(service.rateModel.create).toHaveBeenCalledWith([expect.objectContaining({
      ratePerKg: 1400, indicativeMinPerKgPaise: 1000, indicativeMaxPerKgPaise: 1800,
    })], { session: { isolated: true }, ordered: true });
  });

  it('rejects incomplete or reversed indicative KG ranges before persistence', async () => {
    const service = harness('FIXED_PER_KG');
    await expect(service.publishProductRate({ productId, pricingModel: 'FIXED_PER_KG', ratePerKg: 1400,
      indicativeMinPerKgPaise: 1800, reason: 'Invalid estimate' }, actorId)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.publishProductRate({ productId, pricingModel: 'FIXED_PER_KG', ratePerKg: 1400,
      indicativeMinPerKgPaise: 1900, indicativeMaxPerKgPaise: 1800, reason: 'Invalid estimate' }, actorId)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.rateModel.create).not.toHaveBeenCalled();
  });
});
