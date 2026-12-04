import { describe, expect, it, vi } from 'vitest';
import { aggregate } from 'mingo';
import { AvailabilityService } from '../src/modules/routing/services/availability.service.js';
import { HolidayScope } from '../src/modules/routing/schemas/holiday.schema.js';
import { HolidayService } from '../src/modules/routing/services/holiday.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

describe('bulk availability database work', () => {
  it('returns the same per-date/per-slot counts with one grouped pickup command', async () => {
    const slots = Array.from({ length: 6 }, (_, index) => ({
      _id: `slot-${index}`,
      startTime: `${String(9 + index).padStart(2, '0')}:00`,
      endTime: `${String(10 + index).padStart(2, '0')}:00`,
      displayLabel: `Slot ${index}`,
      maxPickups: 2,
    }));
    const slotModel = {
      find: vi.fn(() => ({ sort: vi.fn().mockResolvedValue(slots) })),
    };
    const settings = { getWorkingDays: vi.fn().mockResolvedValue([1, 2, 3, 4, 5, 6, 7]) };
    const divisions = { findDivisionForAddress: vi.fn().mockResolvedValue({ _id: 'division-1' }) };
    const holidayService = { getHolidayDates: vi.fn().mockResolvedValue(new Set<string>()) };
    const pickupRows: Array<{ scheduledDate: string; timeSlotId: string; status: PickupStatus }> = [];
    const pickupModel = {
      countDocuments: vi.fn(),
      aggregate: vi.fn((pipeline: any[]) => {
        const dates = pipeline[0].$match.scheduledDate.$in as string[];
        for (const [dateIndex, scheduledDate] of dates.entries()) {
          for (const [slotIndex, slot] of slots.entries()) {
            const pairStatus = (dateIndex + slotIndex) % 2 === 0
              ? [PickupStatus.REQUESTED, PickupStatus.CANCELLED]
              : [PickupStatus.IN_PROGRESS, PickupStatus.COMPLETED];
            for (const status of pairStatus) pickupRows.push({ scheduledDate, timeSlotId: String(slot._id), status });
          }
        }
        const result = aggregate(pickupRows, pipeline);
        return { exec: async () => result };
      }),
    };

    const service = new AvailabilityService(
      {} as any,
      {} as any,
      slotModel as any,
      pickupModel as any,
      {} as any,
      divisions as any,
      {} as any,
      holidayService as any,
      settings as any,
    );
    const result = await (service as any).getBulkSlotsAvailability({ pincode: '520001', location: {} });

    expect(pickupRows).toHaveLength(84);
    expect(result.slotsMode.dates).toHaveLength(7);
    expect(pickupModel.aggregate).toHaveBeenCalledTimes(1);
    expect(pickupModel.countDocuments).not.toHaveBeenCalled();
    expect(holidayService.getHolidayDates).toHaveBeenCalledTimes(1);
    expect(holidayService.getHolidayDates.mock.calls[0][0]).toHaveLength(7);
    expect(result.slotsMode.timeSlots.every((slot: { isAvailable: boolean }) => slot.isAvailable)).toBe(true);

    for (const date of result.slotsMode.dates) {
      for (const slot of slots) {
        const oldCount = pickupRows.filter((row) =>
          row.scheduledDate === date.iso &&
          row.timeSlotId === String(slot._id) &&
          row.status !== PickupStatus.CANCELLED &&
          row.status !== PickupStatus.FAILED,
        ).length;
        const actual = result.slotsMode.slotsByDate[date.iso].find((item: { id: string }) => item.id === slot._id);
        expect(actual.remaining).toBe(Math.max(0, slot.maxPickups - oldCount));
        expect(actual.isAvailable).toBe(oldCount < slot.maxPickups);
      }
    }

    const databaseCommands = settings.getWorkingDays.mock.calls.length +
      divisions.findDivisionForAddress.mock.calls.length +
      slotModel.find.mock.calls.length +
      holidayService.getHolidayDates.mock.calls.length +
      pickupModel.aggregate.mock.calls.length;
    expect(databaseCommands).toBe(5);
    const previousPerCellCommandCount = 1 + 1 + 1 + 7 + (7 * slots.length);
    expect(previousPerCellCommandCount).toBe(52);
    expect(previousPerCellCommandCount - databaseCommands).toBe(47);
  });
});

describe('batched holiday lookup', () => {
  it('matches existing scope rules with one indexed date query', async () => {
    const holidays = [
      { date: '2026-12-02', scope: HolidayScope.ALL, vehicleIds: [], divisionIds: [] },
      { date: '2026-12-03', scope: HolidayScope.DIVISIONS, vehicleIds: [], divisionIds: ['division-1'] },
      { date: '2026-12-04', scope: HolidayScope.VEHICLES, vehicleIds: ['vehicle-1'], divisionIds: [] },
      { date: '2026-12-05', scope: HolidayScope.VEHICLES, vehicleIds: ['vehicle-1'], divisionIds: [] },
      { date: '2026-12-05', scope: HolidayScope.DIVISIONS, vehicleIds: [], divisionIds: ['division-1'] },
    ];
    const holidayModel = {
      find: vi.fn(() => ({
        select: vi.fn(() => ({ lean: vi.fn().mockResolvedValue(holidays) })),
      })),
    };
    const service = new HolidayService(holidayModel as any, {} as any, {} as any, {} as any);

    const blocked = await service.getHolidayDates(
      ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-02'],
      undefined,
      'division-1',
    );

    expect(holidayModel.find).toHaveBeenCalledTimes(1);
    expect(holidayModel.find).toHaveBeenCalledWith({ date: { $in: ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'] } });
    expect(blocked).toEqual(new Set(['2026-12-02', '2026-12-03']));
  });
});
