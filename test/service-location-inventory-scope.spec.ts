import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { OperationsService } from '../src/modules/operations/operations.service.js';

describe('operations Service Location compatibility scope', () => {
  const canonicalId = new Types.ObjectId('64b000000000000000000002');
  const aliasId = new Types.ObjectId('64b000000000000000000001');

  it('scopes legacy-assigned staff to canonical and mapped pickup records', async () => {
    const divisions = {
      findOne: vi.fn(async (filter: { _id: Types.ObjectId; isActive?: boolean }) => {
        if (String(filter._id) === String(aliasId)) return { _id: aliasId, operationalOwnerDivisionId: canonicalId };
        if (String(filter._id) === String(canonicalId)) return { _id: canonicalId, isActive: true };
        return null;
      }),
      find: vi.fn().mockReturnValue({ project: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([{ _id: aliasId }]) }) }),
    };
    const db = { collection: vi.fn((name: string) => name === 'divisions'
      ? divisions
      : { findOne: vi.fn().mockResolvedValue({ divisionId: aliasId }) }) };
    const service = Object.create(OperationsService.prototype) as OperationsService & { connection: { db: typeof db } };
    service.connection = { db } as never;

    const scope = await service.inventoryScope({ userId: '64b000000000000000000004', staffRole: 'ACCOUNTANT' }, String(canonicalId));

    expect(scope).toEqual({ divisionId: { $in: [canonicalId, aliasId] } });
  });

  it('rejects a staff request for another Service Location after resolving mapping owners', async () => {
    const foreignId = new Types.ObjectId('64b000000000000000000003');
    const divisions = {
      findOne: vi.fn(async (filter: { _id: Types.ObjectId }) => {
        if (String(filter._id) === String(aliasId)) return { _id: aliasId, operationalOwnerDivisionId: canonicalId };
        if (String(filter._id) === String(foreignId)) return { _id: foreignId, operationalOwnerDivisionId: null };
        if (String(filter._id) === String(canonicalId)) return { _id: canonicalId, isActive: true };
        return null;
      }),
    };
    const db = { collection: vi.fn((name: string) => name === 'divisions'
      ? divisions
      : { findOne: vi.fn().mockResolvedValue({ divisionId: aliasId }) }) };
    const service = Object.create(OperationsService.prototype) as OperationsService & { connection: { db: typeof db } };
    service.connection = { db } as never;

    await expect(service.inventoryScope({ userId: '64b000000000000000000004', staffRole: 'ACCOUNTANT' }, String(foreignId))).rejects.toBeInstanceOf(BadRequestException);
  });
});
