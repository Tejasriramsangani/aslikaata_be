export declare enum StaffRole {
    SUPER_ADMIN = "SUPER_ADMIN",
    YARD_MANAGER = "YARD_MANAGER",
    DISPATCHER = "DISPATCHER",
    ACCOUNTANT = "ACCOUNTANT"
}
export declare const ALL_STAFF: StaffRole[];
export interface StaffAccessRule {
    read?: StaffRole[];
    write?: StaffRole[];
}
export declare const STAFF_ACCESS_KEY = "staffAccess";
export declare const StaffAccess: (rule: StaffAccessRule) => import("@nestjs/common").CustomDecorator<string>;
export declare function isStaffRole(value: unknown): value is StaffRole;
