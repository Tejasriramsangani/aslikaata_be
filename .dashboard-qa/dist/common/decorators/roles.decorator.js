import { SetMetadata } from '@nestjs/common';
export var UserRole;
(function (UserRole) {
    UserRole["CUSTOMER"] = "CUSTOMER";
    UserRole["EMPLOYEE"] = "EMPLOYEE";
    UserRole["ADMIN"] = "ADMIN";
})(UserRole || (UserRole = {}));
export const ROLES_KEY = 'roles';
export const Roles = (...roles) => SetMetadata(ROLES_KEY, roles);
//# sourceMappingURL=roles.decorator.js.map