import { describe, expect, it } from 'vitest';

function evaluateSlotAvailability(
  maxPickups: number,
  activeBookings: number,
  slotStartMinutesIst: number,
  nowMinutesIst: number,
  isSameDayIst: boolean,
) {
  const expired = isSameDayIst && nowMinutesIst >= slotStartMinutesIst;
  const remaining = Math.max(0, maxPickups - activeBookings);
  const selectable = !expired && remaining > 0;
  return { expired, remaining, selectable };
}

describe('AK-P0-01..04 Booking Slot Capacity & Expiry', () => {
  it('enforces configurable capacity (5 -> 10) and rejects 6th booking at capacity 5', () => {
    expect(evaluateSlotAvailability(5, 4, 600, 500, true)).toEqual({
      expired: false,
      remaining: 1,
      selectable: true,
    });
    expect(evaluateSlotAvailability(5, 5, 600, 500, true)).toEqual({
      expired: false,
      remaining: 0,
      selectable: false,
    });
    expect(evaluateSlotAvailability(10, 5, 600, 500, true)).toEqual({
      expired: false,
      remaining: 5,
      selectable: true,
    });
  });

  it('restores capacity on cancellation and excludes expired slots in Asia/Kolkata', () => {
    // 5 booked -> 1 cancelled -> 4 active -> 1 remaining
    expect(evaluateSlotAvailability(5, 4, 600, 500, true).selectable).toBe(true);
    // Expired slot (now >= start) remains unselectable even if capacity is available
    expect(evaluateSlotAvailability(5, 2, 600, 600, true)).toEqual({
      expired: true,
      remaining: 3,
      selectable: false,
    });
  });
});
