import { describe, expect, it, vi } from 'vitest';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DivisionService } from '../src/modules/routing/services/division.service.js';

describe('service area validation', () => {
  it('rejects invalid pincodes and unexpected update fields before writing', async () => {
    const model = { findByIdAndUpdate: vi.fn(), findOne: vi.fn(), create: vi.fn() };
    const service = new DivisionService(model as any);
    await expect(service.create({ name: 'Area', code: 'A', pincodes: ['invalid'] })).rejects.toThrow('six-digit');
    await expect(service.update('id', { isActive: 'yes' } as any)).rejects.toThrow('Invalid active status');
    await expect(service.update('id', { $set: { isActive: true } } as any)).rejects.toThrow('Unknown service area field');
    expect(model.create).not.toHaveBeenCalled();
    expect(model.findByIdAndUpdate).not.toHaveBeenCalled();
  });
  it('normalizes valid codes and duplicate pincodes', async () => {
    const model = { findOne: vi.fn().mockReturnValue({ session: vi.fn().mockResolvedValue(null) }), create: vi.fn().mockResolvedValue([{_id: 'test-location'}]) };
    const session = {};
    const finance = { initializeLocationAccounts: vi.fn() };
    const actor = { userId: 'admin', staffRole: 'SUPER_ADMIN' };
    const service = new DivisionService(model as any, { runInTransaction: (fn: any) => fn(session) } as any, { getNextSequence: vi.fn() } as any, finance as never);
    await service.create({ name: ' Area ', code: ' a ', pincodes: ['520001', '520001'] }, actor);
    expect(finance.initializeLocationAccounts).toHaveBeenCalledWith('test-location', actor, session);
    expect(model.create).toHaveBeenCalledWith([{ name: 'Area', code: 'A', pincodes: ['520001'], isActive: true }], { session, ordered: true });
  });
  it('rejects an overlapping active area before writing', async () => {
    const findOne = vi.fn().mockReturnValueOnce({ session: vi.fn().mockResolvedValue(null) }).mockReturnValueOnce({ session: vi.fn().mockResolvedValue({ name: 'Existing' }) });
    const model = { findOne, create: vi.fn() };
    const service = new DivisionService(model as any, { runInTransaction: (fn: any) => fn({}) } as any, { getNextSequence: vi.fn() } as any);
    await expect(service.create({ name: 'Area', code: 'A', pincodes: ['520001'] })).rejects.toThrow('overlaps');
    expect(model.create).not.toHaveBeenCalled();
  });
  it('rejects unclosed polygon rings', async () => {
    const model = { findByIdAndUpdate: vi.fn() };
    const service = new DivisionService(model as any);
    await expect(service.update('id', { boundary: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [2, 2]]] } })).rejects.toThrow('Invalid polygon');
    expect(model.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('maps an inactive same-city location without changing pickup references, provisions canonical accounts and audits in one session', async () => {
    const session = { id: 'transaction-session' };
    const source = { _id: '64b000000000000000000001', name: 'Vijayawada East', city: 'Vijayawada', state: 'Andhra Pradesh', code: 'VJA_E', isActive: false, operationalOwnerDivisionId: null };
    const canonical = { _id: '64b000000000000000000002', name: 'Vijayawada', city: 'Vijayawada', state: 'Andhra Pradesh', code: 'VJA_C', isActive: true, operationalOwnerDivisionId: null };
    const docQuery = (value: unknown) => ({ session: vi.fn(() => Promise.resolve(value)) });
    const collection = {
      find: vi.fn(() => ({ project: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([]) }) })),
      countDocuments: vi.fn().mockResolvedValue(0),
    };
    const pickupModel = {
      find: vi.fn(() => ({ select: vi.fn().mockReturnValue({ session: vi.fn().mockReturnValue({ lean: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue([{ _id: '64b000000000000000000003', pickupCode: 'AK-OPEN-001' }]) }) }) }) })),
      db: { collection: vi.fn(() => collection) },
    };
    const divisionModel = {
      findById: vi.fn().mockReturnValueOnce(docQuery(source)).mockReturnValueOnce(docQuery(canonical)),
      updateOne: vi.fn().mockResolvedValue({ matchedCount: 1 }),
    };
    const auditModel = { create: vi.fn().mockResolvedValue([]) };
    const accounts = [{ code: 'CASH' }, { code: 'PICKUP_PAYABLES' }, { code: 'PICKUP_ACQUISITION_EXPENSE' }];
    const finance = { initializeLocationAccounts: vi.fn().mockResolvedValue(accounts) };
    const transactions = { runInTransaction: vi.fn((work: (tx: typeof session) => Promise<unknown>) => work(session)) };
    const sequence = { getNextSequence: vi.fn() };
    const service = new DivisionService(divisionModel as never, transactions as never, sequence as never, finance as never, pickupModel as never, auditModel as never);

    const result = await service.mapLegacyOperationalOwner(source._id, { canonicalDivisionId: canonical._id, reason: 'Consolidate open Vijayawada work under canonical location.' }, { userId: 'super-admin-1', staffRole: 'SUPER_ADMIN' });

    expect(result).toMatchObject({ sourceDivisionId: source._id, canonicalDivisionId: canonical._id, accountCount: 3, idempotent: false });
    expect(divisionModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: source._id }),
      expect.objectContaining({ $set: expect.objectContaining({ operationalOwnerDivisionId: canonical._id, operationalOwnerMappedById: 'super-admin-1' }) }),
      { session, runValidators: true },
    );
    expect(auditModel.create).toHaveBeenCalledWith([expect.objectContaining({ actorId: 'super-admin-1', action: 'SERVICE_LOCATION_OPERATIONAL_OWNER_MAPPED', metadata: expect.objectContaining({ sourceDivisionId: source._id, canonicalDivisionId: canonical._id, mappedOpenPickupCodes: ['AK-OPEN-001'], originalPickupLocationReferencesPreserved: true }) })], { session, ordered: true });
    expect(finance.initializeLocationAccounts).toHaveBeenCalledWith(canonical._id, expect.objectContaining({ userId: 'super-admin-1' }), session);
    expect(pickupModel).not.toHaveProperty('updateMany');
  });

  it('blocks non-Super-Admin location mappings before database writes', async () => {
    const service = new DivisionService({} as never);
    await expect(service.mapLegacyOperationalOwner('64b000000000000000000001', { canonicalDivisionId: '64b000000000000000000002', reason: 'map it' }, { userId: 'admin-1', staffRole: 'ADMIN' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks mapping when an open pickup already has a financial dependency', async () => {
    const session = { id: 'transaction-session' };
    const source = { _id: '64b000000000000000000001', name: 'Vijayawada East', city: 'Vijayawada', state: 'Andhra Pradesh', isActive: false, operationalOwnerDivisionId: null };
    const canonical = { _id: '64b000000000000000000002', name: 'Vijayawada', city: 'Vijayawada', state: 'Andhra Pradesh', isActive: true, operationalOwnerDivisionId: null };
    const docQuery = (value: unknown) => ({ session: vi.fn(() => Promise.resolve(value)) });
    const pickupModel = {
      find: vi.fn(() => ({ select: vi.fn().mockReturnValue({ session: vi.fn().mockReturnValue({ lean: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue([{ _id: '64b000000000000000000003', pickupCode: 'AK-OPEN-002' }]) }) }) }) })),
      db: { collection: vi.fn((name: string) => ({
        find: vi.fn(() => ({ project: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue(name === 'settlements' ? [{ _id: 'settlement-1' }] : []) }) })),
        countDocuments: vi.fn().mockResolvedValue(name === 'invoices' ? 1 : 0),
      })) },
    };
    const divisionModel = { findById: vi.fn().mockReturnValueOnce(docQuery(source)).mockReturnValueOnce(docQuery(canonical)), updateOne: vi.fn() };
    const finance = { initializeLocationAccounts: vi.fn() };
    const service = new DivisionService(divisionModel as never, { runInTransaction: (work: (tx: typeof session) => Promise<unknown>) => work(session) } as never, { getNextSequence: vi.fn() } as never, finance as never, pickupModel as never, { create: vi.fn() } as never);

    await expect(service.mapLegacyOperationalOwner(source._id, { canonicalDivisionId: canonical._id, reason: 'Consolidate open Vijayawada work.' }, { userId: 'super-admin-1', staffRole: 'SUPER_ADMIN' })).rejects.toBeInstanceOf(ConflictException);
    expect(divisionModel.updateOne).not.toHaveBeenCalled();
    expect(finance.initializeLocationAccounts).not.toHaveBeenCalled();
  });
});
