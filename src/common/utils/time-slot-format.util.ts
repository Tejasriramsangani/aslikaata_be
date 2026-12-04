/**
 * Canonical time slot parsing, validation, and formatting utilities.
 * Display format is strictly: "9:00AM - 10:00AM" (no leading zero on hour,
 * 2-digit minutes, uppercase AM/PM with no space, single spaces around "-").
 */

const HH_MM_REGEX = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function parseTimeToMinutes(hhmm: string): number | null {
  const trimmed = String(hhmm || '').trim();
  const match = HH_MM_REGEX.exec(trimmed);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

export function formatMinutesTo12Hour(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, '0')}${period}`;
}

export function formatTimeSlotLabel(startTime: string, endTime: string): string {
  const startMins = parseTimeToMinutes(startTime);
  const endMins = parseTimeToMinutes(endTime);
  if (startMins === null || endMins === null) {
    return `${startTime} - ${endTime}`;
  }
  return `${formatMinutesTo12Hour(startMins)} - ${formatMinutesTo12Hour(endMins)}`;
}
