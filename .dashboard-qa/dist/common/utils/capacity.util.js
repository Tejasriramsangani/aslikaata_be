export const DEFAULT_MAX_PICKUPS_PER_EMPLOYEE_PER_DAY = 3;
export function maxPickupsPerEmployeePerDay() {
    const parsed = Number(process.env.MAX_PICKUPS_PER_EMPLOYEE_PER_DAY);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_PICKUPS_PER_EMPLOYEE_PER_DAY;
}
//# sourceMappingURL=capacity.util.js.map