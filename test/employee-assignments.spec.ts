import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { SequenceService } from '../src/common/database/sequence.service.js';
import { EmployeesService } from '../src/modules/employees/employees.service.js';

const objectId = (value: number) => value.toString(16).padStart(24, '0');

function build() {
  const profile = {
    _id: new Types.ObjectId(objectId(10)),
    userId: new Types.ObjectId(objectId(20)),
    employeeCode: 'EMP-010',
    fullName: 'Employee Ten',
  };
  const profileModel = { findById: vi.fn(() => ({ lean: vi.fn(async () => profile) })) };
  const pickupModel = {
    distinct: vi.fn(async () => [new Types.ObjectId(objectId(101))]),
    aggregate: vi.fn(async (pipeline: any[]) => {
      if (pipeline.some((stage) => stage.$facet)) {
        return [{
          items: [{ id: objectId(101), pickupCode: 'AK-101', isCurrentAssignment: true }],
          total: [{ count: 1 }],
          summary: [{
            totalAssigned: 3,
            currentAssigned: 1,
            upcoming: 1,
            inProgress: 1,
            completed: 8,
            cancelled: 2,
            todayAssigned: 2,
            todayScheduled: 1,
            completedToday: 1,
            dayLoad: 2,
            collectedGrams: 125_500,
          }],
        }];
      }
      return [{ date: '2026-11-17', completed: 1 }];
    }),
  };
  const eventModel = {
    distinct: vi.fn(async () => [new Types.ObjectId(objectId(102)), new Types.ObjectId(objectId(101))]),
    aggregate: vi.fn(async () => [{ items: [{ eventType: 'ASSIGNMENT_REASSIGNED' }], total: [{ count: 1 }] }]),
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

describe('Employee assignment and workload reporting', () => {
  it('uses distinct historical pickups while terminal metrics retain final assignment attribution', async () => {
    const { service, pickupModel } = build();

    const report = await service.employeeAssignments(objectId(10), { page: '1', limit: '15' });
    expect(report).toMatchObject({
      total: 1,
      summary: {
        totalAssigned: 3,
        completed: 8,
        cancelled: 2,
        completionRate: 80,
        completionRateDenominator: 10,
        collectedKg: 125.5,
      },
      events: { total: 1 },
      scope: { timezone: 'Asia/Kolkata' },
    });
    expect(report.dailyCompletions).toHaveLength(7);
    expect(report.dailyCompletions.every((item) => Number.isInteger(item.completed) && item.completed >= 0)).toBe(true);

    const reportPipeline = pickupModel.aggregate.mock.calls[0][0] as any[];
    const summaryGroup = reportPipeline.find((stage) => stage.$facet).$facet.summary[0].$group;
    expect(JSON.stringify(summaryGroup.todayAssigned)).toContain('$assignment.assignedAt');
    expect(JSON.stringify(summaryGroup.todayScheduled)).toContain('$scheduledDate');
  });

  it('applies bounded former-assignment pagination and limits history to assignment events', async () => {
    const { service, pickupModel, eventModel } = build();

    const report = await service.employeeAssignments(objectId(10), {
      page: '2',
      limit: '5',
      eventPage: '2',
      view: 'former',
    });
    expect(report.events.page).toBe(2);

    const itemPipeline = pickupModel.aggregate.mock.calls[0][0] as any[];
    const facets = itemPipeline.find((stage) => stage.$facet).$facet;
    expect(facets.items).toContainEqual({ $match: { isCurrentAssignment: false } });
    expect(facets.items).toContainEqual({ $skip: 5 });
    expect(facets.items).toContainEqual({ $limit: 5 });

    const eventPipeline = eventModel.aggregate.mock.calls[0][0] as any[];
    const eventMatch = eventPipeline[0].$match;
    expect(eventMatch.$and[1].$or).toEqual(expect.arrayContaining([
      { toStatus: 'ASSIGNED' },
      { 'payload.action': { $in: ['UNASSIGNED', 'REASSIGNED'] } },
    ]));
    const eventFacet = eventPipeline.find((stage) => stage.$facet).$facet;
    expect(eventFacet.items).toContainEqual({ $skip: 15 });
    expect(eventFacet.items).toContainEqual({ $limit: 15 });
  });

  it('fails closed for invalid views and unbounded pagination before pickup reporting queries', async () => {
    const { service, pickupModel } = build();

    await expect(service.employeeAssignments(objectId(10), { view: 'invented' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.employeeAssignments(objectId(10), { limit: '51' })).rejects.toBeInstanceOf(BadRequestException);
    expect(pickupModel.distinct).not.toHaveBeenCalled();
  });
});
