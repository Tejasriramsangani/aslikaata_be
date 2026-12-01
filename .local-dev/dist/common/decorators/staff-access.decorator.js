import { SetMetadata } from '@nestjs/common';
export var StaffRole;
(function (StaffRole) {
    StaffRole["SUPER_ADMIN"] = "SUPER_ADMIN";
    StaffRole["YARD_MANAGER"] = "YARD_MANAGER";
    StaffRole["DISPATCHER"] = "DISPATCHER";
    StaffRole["ACCOUNTANT"] = "ACCOUNTANT";
})(StaffRole || (StaffRole = {}));
export const ALL_STAFF = [
    StaffRole.SUPER_ADMIN,
    StaffRole.YARD_MANAGER,
    StaffRole.DISPATCHER,
    StaffRole.ACCOUNTANT,
];
export const STAFF_ACCESS_KEY = 'staffAccess';
export const StaffAccess = (rule) => SetMetadata(STAFF_ACCESS_KEY, rule);
export function isStaffRole(value) {
    return typeof value === 'string' && Object.values(StaffRole).includes(value);
}
//# sourceMappingURL=staff-access.decorator.js.map