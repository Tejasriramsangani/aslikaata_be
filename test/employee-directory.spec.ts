import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { SequenceService } from '../src/common/database/sequence.service.js';
import { EmployeesService } from '../src/modules/employees/employees.service.js';

function serviceWith(result: any, db?: any) {
  const aggregate = vi.fn(async () => [result]);
  const service = new EmployeesService(
    { aggregate, ...(db ? { db } : {}) } as any,
    {} as any,
    {} as any,
    {} as any,
    new SequenceService({} as any),
  );
  return { service, aggregate };
}

describe('Admin employee directory reporting', () => {
  it('uses primary location IDs for roster and pickup metrics', async () => {
    const { service, aggregate } = serviceWith({ items: [], summary: [] });
    await service.employeeDirectory({ divisionId: '0000000000000000000001f5' });
    const pipeline = aggregate.mock.calls[0][0] as any[];
    expect(String(pipeline[0].$match.divisionId)).toBe('0000000000000000000001f5');
    const metrics = pipeline.find(p => p.$lookup?.from === 'pickups').$lookup.pipeline;
    expect(String(metrics[0].$match.divisionId)).toBe('0000000000000000000001f5');
    expect(pipeline.some(p => p.$lookup?.from === 'divisions')).toBe(true);
  });
  it('includes employees and assigned pickups from mapped legacy location IDs under the canonical roster', async () => {
    const canonical = new Types.ObjectId('64b000000000000000000002');
    const alias = new Types.ObjectId('64b000000000000000000001');
    const divisions = {
      findOne: vi.fn(async (filter: { _id: Types.ObjectId }) => ({ _id: filter._id, isActive: true, operationalOwnerDivisionId: null })),
      find: vi.fn().mockReturnValue({ project: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([{ _id: alias }]) }) }),
    };
    const db = { collection: vi.fn(() => divisions) };
    const { service, aggregate } = serviceWith({ items: [], summary: [] }, db);

    await service.employeeDirectory({ divisionId: String(canonical) }, { userId: '64b000000000000000000004', staffRole: 'SUPER_ADMIN' });

    const pipeline = aggregate.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(pipeline[0]?.$match).toEqual({ divisionId: { $in: [canonical, alias] } });
    const metrics = pipeline.find((stage) => stage.$lookup && (stage.$lookup as { from: string }).from === 'pickups')?.$lookup as { pipeline: Array<Record<string, unknown>> };
    expect(metrics.pipeline[0]?.$match).toEqual(expect.objectContaining({ divisionId: { $in: [canonical, alias] } }));
  });
  it('returns bounded paginated results and filter-wide KPI totals', async () => {
    const row = { id: 'employee-1', employeeCode: 'EMP-001', fullName: 'Employee One' };
    const summary = { total: 12, active: 9, onDuty: 6, offDuty: 3, currentlyAssigned: 4, completedToday: 8 };
    const { service, aggregate } = serviceWith({ items: [row], summary: [summary] });

    await expect(service.employeeDirectory({ page: '2', limit: '5', duty: 'ON', sort: 'completed-desc' })).resolves.toMatchObject({
      items: [row],
      total: 12,
      page: 2,
      limit: 5,
      summary,
      scope: { timezone: 'Asia/Kolkata' },
    });

    const pipeline = aggregate.mock.calls[0][0] as any[];
    expect(pipeline[0]).toEqual({ $match: { onDuty: true } });
    const facet = pipeline.find((stage) => stage.$facet)?.$facet;
    expect(facet.items).toContainEqual({ $skip: 5 });
    expect(facet.items).toContainEqual({ $limit: 5 });
  });

  it('fails closed for unbounded pagination and invented employee roles', async () => {
    const { service, aggregate } = serviceWith({ items: [], summary: [] });
    await expect(service.employeeDirectory({ page: '0' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.employeeDirectory({ limit: '101' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.employeeDirectory({ role: 'DRIVER' })).rejects.toBeInstanceOf(BadRequestException);
    expect(aggregate).not.toHaveBeenCalled();
  });
});
