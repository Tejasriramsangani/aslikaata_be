/**
 * How many pickups one employee can be given for a single day. Beyond this the employee shows as
 * "Busy" for that date on the admin assign screen and the server refuses another assignment.
 * Override with MAX_PICKUPS_PER_EMPLOYEE_PER_DAY in .env.
 */
export const DEFAULT_MAX_PICKUPS_PER_EMPLOYEE_PER_DAY = 100;

export function maxPickupsPerEmployeePerDay(): number {
  const configured = Number(process.env.MAX_PICKUPS_PER_EMPLOYEE_PER_DAY);
  return Number.isSafeInteger(configured) && configured > 0
    ? configured
    : DEFAULT_MAX_PICKUPS_PER_EMPLOYEE_PER_DAY;
}
