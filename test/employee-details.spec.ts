import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { SequenceService } from '../src/common/database/sequence.service.js';
import { EmployeesService } from '../src/modules/employees/employees.service.js';

const OID = (value: number) => value.toString(16).padStart(24, '0');

function build(options: { pickupAggregate?: any[]; historyAggregate?: any[] } = {}) {
  const profile = { _id: new Types.ObjectId(OID(10)), userId: new Types.ObjectId(OID(20)), employeeCode: 'EMP-10', fullName: 'Employee Ten' };
  const profileModel = { findById: vi.fn(() => ({ lean: vi.fn(async () => profile) })) };
  const pickupModel = {
    distinct: vi.fn(async () => [new Types.ObjectId(OID(101))]),
    aggregate: vi.fn(async (pipeline: any[]) => {
      if (pipeline.some((stage) => stage.$facet)) return options.historyAggregate ?? [];
      return options.pickupAggregate ?? [];
    }),
  };
  const eventModel = {
    distinct: vi.fn(async () => [new Types.ObjectId(OID(101)), new Types.ObjectId(OID(102))]),
    aggregate: vi.fn(async () => [{ items: [], total: [] }]),
  };
  const service = new EmployeesService(
    profileModel as any,
    {} as any,
    {} as any,
    {} as any,
    new SequenceService({} as any),
    undefined,
    pickupModel as any,
    undefined,
    eventModel as any,
  );
  return { service, pickupModel, eventModel };
}

describe('Employee details reporting', () => {
  it('keeps historical assigned totals distinct while final-assignment metrics come from current pickup ownership', async () => {
    const { service, pickupModel } = build({ pickupAggregate: [{ completed: 4, active: 2, cancelled: 1, netWeightGrams: 125_500, completedToday: 1 }] });
    await expect(service.employeePerformance(OID(10))).resolves.toMatchObject({
      totalAssigned: 2,
      completed: 4,
      active: 2,
      cancelled: 1,
      totalScrapCollectedKg: 125.5,
      completedToday: 1,
    });
    const performancePipeline = pickupModel.aggregate.mock.calls[0][0] as any[];
    expect(performancePipeline[0].$match['assignment.employeeProfileId']).toEqual(new Types.ObjectId(OID(10)));
  });

  it('uses bounded deterministic pickup-history pagination and preserves payment authorization', async () => {
    const { service, pickupModel } = build({ historyAggregate: [{ items: [{ pickupCode: 'AK-1' }], total: [{ count: 7 }] }] });
    await expect(service.employeePickupHistory(OID(10), { page: '2', limit: '3', sort: 'scheduled-newest' }, false)).resolves.toMatchObject({
      total: 7,
      page: 2,
      limit: 3,
      paymentVisible: false,
    });
    const historyPipeline = pickupModel.aggregate.mock.calls.find((call) => (call[0] as any[]).some((stage) => stage.$facet))?.[0] as any[];
    const facet = historyPipeline.find((stage) => stage.$facet).$facet;
    expect(facet.items).toContainEqual({ $skip: 3 });
    expect(facet.items).toContainEqual({ $limit: 3 });
  });

  it('rejects invalid history ranges without querying operational data', async () => {
    const { service, pickupModel } = build();
    await expect(service.employeePickupHistory(OID(10), { from: '2026-11-10', to: '2026-11-01' }, true)).rejects.toBeInstanceOf(BadRequestException);
    expect(pickupModel.distinct).not.toHaveBeenCalled();
  });

  it('reports explicit timeline coverage for non-append-only duty and profile streams', async () => {
    const { service, eventModel } = build();
    const result = await service.employeeActivity(OID(10), '1', '15');
    expect(result.coverage).toEqual(expect.arrayContaining([expect.stringMatching(/latest persisted duty change/i), expect.stringMatching(/profile edits/i)]));
    const pipeline = eventModel.aggregate.mock.calls[0][0] as any[];
    expect(pipeline.some((stage) => stage.$unionWith?.coll === 'auditlogs')).toBe(true);
    expect(pipeline.some((stage) => stage.$unionWith?.coll === 'employeeprofiles')).toBe(true);
  });
});
