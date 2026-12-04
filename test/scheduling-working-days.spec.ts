import { describe, expect, it, vi } from 'vitest';
import { AppSettingsService } from '../src/modules/routing/services/app-settings.service.js';
import { AvailabilityService } from '../src/modules/routing/services/availability.service.js';

describe('pickup working days', () => {
  it('validates and normalizes configuration before saving', async () => {
    const model = { findOneAndUpdate: vi.fn().mockResolvedValue({}) };
    const service = new AppSettingsService(model as any);
    await expect(service.updateWorkingDays([])).rejects.toThrow();
    await expect(service.updateWorkingDays([0, 8])).rejects.toThrow();
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
    await expect(service.updateWorkingDays([7, 1, 1])).resolves.toEqual([1, 7]);
    expect(model.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });
  it('reports per-date remaining capacity and excludes closed holidays', async () => {
    const slots = { find: vi.fn().mockReturnValue({ sort: async () => [{ _id: 'slot', startTime: '09:00', endTime: '11:00', displayLabel: '9–11', maxPickups: 2 }] }) };
    const pickups = { aggregate: vi.fn((pipeline: any[]) => ({
      exec: async () => [{ _id: { scheduledDate: pipeline[0].$match.scheduledDate.$in[0], timeSlotId: 'slot' }, count: 2 }],
    })) };
    const holiday = { getHolidayDates: vi.fn().mockResolvedValue(new Set<string>()) };
    const settings = { getWorkingDays: vi.fn().mockResolvedValue([1, 2, 3, 4, 5, 6, 7]) };
    const divisions = { findDivisionForAddress: vi.fn().mockResolvedValue(null) };
    const service = new AvailabilityService({} as any, {} as any, slots as any, pickups as any, {} as any, divisions as any, {} as any, holiday as any, settings as any);
    const result = await (service as any).getBulkSlotsAvailability({ pincode: '520001' });
    expect(result.slotsMode.dates).toHaveLength(7);
    expect(holiday.getHolidayDates).toHaveBeenCalledTimes(1);
    expect(pickups.aggregate).toHaveBeenCalledTimes(1);
    expect(result.slotsMode.slotsByDate[result.slotsMode.dates[0].iso][0].remaining).toBe(0);
    expect(result.slotsMode.timeSlots[0].isAvailable).toBe(true);
    holiday.getHolidayDates.mockResolvedValue(new Set(result.slotsMode.dates.map((date: { iso: string }) => date.iso)));
    const closed = await (service as any).getBulkSlotsAvailability({ pincode: '520001' });
    expect(closed.slotsMode.dates).toHaveLength(0);
    expect(pickups.aggregate).toHaveBeenCalledTimes(1);
  });
});
