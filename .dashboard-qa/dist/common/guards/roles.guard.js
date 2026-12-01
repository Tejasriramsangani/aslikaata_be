var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Injectable, ForbiddenException, } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, UserRole } from '../decorators/roles.decorator.js';
import { STAFF_ACCESS_KEY, StaffRole, } from '../decorators/staff-access.decorator.js';
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
let RolesGuard = class RolesGuard {
    reflector;
    constructor(reflector) {
        this.reflector = reflector;
    }
    canActivate(context) {
        const requiredRoles = this.reflector.getAllAndOverride(ROLES_KEY, [context.getHandler(), context.getClass()]);
        if (!requiredRoles || requiredRoles.length === 0) {
            return true;
        }
        const request = context.switchToHttp().getRequest();
        const { user } = request;
        if (!user || !user.roles) {
            throw new ForbiddenException('Access denied: insufficient permissions');
        }
        const hasRole = requiredRoles.some((role) => user.roles.includes(role));
        if (!hasRole) {
            throw new ForbiddenException('Access denied: role not permitted for this endpoint');
        }
        const passesViaAdminOnly = requiredRoles.includes(UserRole.ADMIN) &&
            !requiredRoles.some((r) => r !== UserRole.ADMIN && user.roles.includes(r));
        if (!passesViaAdminOnly) {
            return true;
        }
        const staffRole = user.staffRole;
        if (!staffRole) {
            throw new ForbiddenException('Access denied: no staff role is assigned to this account');
        }
        if (staffRole === StaffRole.SUPER_ADMIN) {
            return true;
        }
        const rule = this.reflector.getAllAndOverride(STAFF_ACCESS_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        const isRead = READ_METHODS.has(String(request.method || 'GET').toUpperCase());
        const allowed = (isRead ? rule?.read : rule?.write) ?? [];
        if (!allowed.includes(staffRole)) {
            throw new ForbiddenException(`Access denied: the ${staffRole.replace(/_/g, ' ').toLowerCase()} role cannot ${isRead ? 'view' : 'change'} this resource`);
        }
        return true;
    }
};
RolesGuard = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [Reflector])
], RolesGuard);
export { RolesGuard };
//# sourceMappingURL=roles.guard.js.map