import { describe, expect, it } from 'vitest';
import { formatMinutesTo12Hour, formatTimeSlotLabel, parseTimeToMinutes } from '../src/common/utils/time-slot-format.util.js';

describe('Time slot canonical formatting & chronological ordering', () => {
  it('formats 24-hour times to strict "9:00AM - 10:00AM" format', () => {
    expect(formatTimeSlotLabel('08:00', '09:00')).toBe('8:00AM - 9:00AM');
    expect(formatTimeSlotLabel('09:00', '10:00')).toBe('9:00AM - 10:00AM');
    expect(formatTimeSlotLabel('11:00', '12:00')).toBe('11:00AM - 12:00PM');
    expect(formatTimeSlotLabel('12:00', '13:00')).toBe('12:00PM - 1:00PM');
    expect(formatTimeSlotLabel('13:00', '14:00')).toBe('1:00PM - 2:00PM');
    expect(formatTimeSlotLabel('17:30', '18:30')).toBe('5:30PM - 6:30PM');
    expect(formatMinutesTo12Hour(0)).toBe('12:00AM');
  });

  it('parses minutes from midnight and sorts chronologically', () => {
    const raw = ['13:00', '09:00', '12:00', '17:00', '11:00'];
    const sorted = [...raw].sort((a, b) => (parseTimeToMinutes(a) ?? 0) - (parseTimeToMinutes(b) ?? 0));
    expect(sorted).toEqual(['09:00', '11:00', '12:00', '13:00', '17:00']);
  });
});
