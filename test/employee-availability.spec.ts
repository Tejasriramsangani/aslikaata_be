import { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AvailabilityService } from '../src/modules/routing/services/availability.service.js';

const OID = (value: number) => value.toString(16).padStart(24, '0');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function query(rows: any[]) {
  const value: any = { select: vi.fn(() => value), sort: vi.fn(() => value), limit: vi.fn(() => value), lean: vi.fn(async () => rows) };
  return value;
}

function build(options: { onDuty?: boolean; holiday?: boolean; employeeBookings?: number; globalBookings?: number; paymentBlocked?: boolean } = {}) {
  const slotId = OID(30);
  const employeeRows = Array.from({ length: options.employeeBookings ?? 1 }, (_, index) => ({
    _id: new Types.ObjectId(OID(100 + index)), pickupCode: `AK-${index + 1}`, status: 'ASSIGNED', scheduledDate: today, timeSlotId: new Types.ObjectId(slotId), timeSlotSnapshot: { displayLabel: '09:00 - 11:00', startTime: '09:00' }, addressSnapshot: { city: 'Vijayawada' },
  }));
  const globalRows = Array.from({ length: options.globalBookings ?? 2 }, (_, index) => ({ timeSlotId: new Types.ObjectId(slotId), index }));
  const upcomingRows = [{ _id: new Types.ObjectId(OID(150)), pickupCode: 'AK-UPCOMING', status: 'ASSIGNED', scheduledDate: today, timeSlotSnapshot: { displayLabel: '09:00 - 11:00' }, addressSnapshot: { city: 'Vijayawada' } }];
  const pickups = {
    find: vi.fn((filter: any) => {
      if (filter.scheduledDate && typeof filter.scheduledDate === 'object') return query(upcomingRows);
      if (filter['assignment.employeeProfileId']) return query(employeeRows);
      return query(globalRows);
    }),
    countDocuments: vi.fn(async (filter: any) => {
      if (filter.status === 'ASSIGNED') return 1;
      if (filter.status === 'COMPLETED') return 2;
      return Array.isArray(filter.status?.$in) && filter.status.$in.includes('ASSIGNED') ? 3 : 2;
    }),
  };
  const slots = {
    find: vi.fn(() => ({
      sort: vi.fn(() => ({
        lean: vi.fn(async () => [{ _id: new Types.ObjectId(slotId), displayLabel: '09:00 - 11:00', startTime: '09:00', endTime: '11:00', maxPickups: 5 }]),
      })),
    })),
  };
  const employee = {
    findById: vi.fn(() => ({
      lean: vi.fn(async () => ({ _id: new Types.ObjectId(OID(10)), userId: new Types.ObjectId(OID(20)), employeeCode: 'EMP-10', fullName: 'Employee Ten', status: 'APPROVED', onDuty: options.onDuty ?? true, dutyChangedAt: new Date('2026-11-17T05:00:00Z') })),
    })),
  };
  const users = {
    findById: vi.fn(() => ({
      select: vi.fn(() => ({ lean: vi.fn(async () => ({ status: 'ACTIVE' })) })),
    })),
  };
  const holiday = { isHoliday: vi.fn(async () => options.holiday ?? false) };
  const settings = { getWorkingDays: vi.fn(async () => [1, 2, 3, 4, 5, 6, 7]), getOrderRules: vi.fn(async () => ({ maxPickupsPerEmployeeSlot: 2 })) };
  const paymentInstructionModel = { exists: vi.fn(async () => options.paymentBlocked ? { _id: OID(200) } : null) };
  const service = new AvailabilityService({} as any, {} as any, slots as any, pickups as any, {} as any, {} as any, {} as any, holiday as any, settings as any, employee as any, users as any, undefined, undefined, paymentInstructionModel as any);
  return { service, pickups, holiday, slotId };
}

afterEach(() => { delete process.env.ENABLE_TRANSACTION_AUTHORIZATION; });

describe('Employee-specific scheduling availability', () => {
  it('combines real slots, employee bookings, global bookings and shared day capacity', async () => {
    const { service, slotId } = build({ employeeBookings: 1, globalBookings: 2 });
    const result = await service.getEmployeeAvailability(OID(10), today);
    expect(result.timezone).toBe('Asia/Kolkata');
    expect(result.capacity).toMatchObject({ dailyLimit: 100, dayLoad: 1, remaining: 99, employeeSlotLimit: 2 });
    expect(result.slots[0]).toMatchObject({ id: slotId, isAvailable: true, employeeBooked: 1, employeeRemaining: 1, globalBooked: 2, globalRemaining: 3 });
    expect(result.workload).toMatchObject({ scheduled: 1, completedToday: 2 });
  });

  it('keeps account, duty, holidays and scheduling availability distinct', async () => {
    const { service } = build({ onDuty: false, holiday: true });
    const result = await service.getEmployeeAvailability(OID(10), today);
    expect(result.employee.accountStatus).toBe('ACTIVE');
    expect(result.employee.onDuty).toBe(false);
    expect(result.restrictions.reasons).toEqual(expect.arrayContaining(['HOLIDAY', 'OFF_DUTY']));
    expect(result.slots.every((slot) => !slot.isAvailable)).toBe(true);
  });

  it('passes the current pickup exclusion into employee and global conflict queries', async () => {
    const { service, pickups } = build();
    await service.getEmployeeAvailability(OID(10), today, OID(99));
    const dateQueries = pickups.find.mock.calls.map((call) => call[0]).filter((filter) => filter.scheduledDate === today);
    expect(dateQueries).toHaveLength(2);
    expect(dateQueries.every((filter) => String(filter._id.$ne) === OID(99))).toBe(true);
  });

  it('restores unresolved P5 payment blocking from persisted instructions after a fresh service read', async () => {
    process.env.ENABLE_TRANSACTION_AUTHORIZATION = 'true';
    const { service } = build({ paymentBlocked: true });
    const result = await service.getEmployeeAvailability(OID(10), today);
    expect(result.restrictions.reasons).toContain('UNRESOLVED_ONLINE_PAYMENT');
    expect(result.slots.every((slot) => !slot.isAvailable)).toBe(true);
  });
});
