var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
export class DispatchPermission {
}
let ProductionDispatchPermission = class ProductionDispatchPermission extends DispatchPermission {
    capabilities() {
        return {
            assignment: process.env.ENABLE_VERIFIED_DISPATCH_ASSIGNMENT === 'true',
            unassignment: process.env.ENABLE_VERIFIED_DISPATCH_UNASSIGN === 'true',
            reassignment: process.env.ENABLE_VERIFIED_DISPATCH_REASSIGNMENT === 'true',
        };
    }
    assertAllowed(action, _context) {
        if (!this.capabilities()[action]) {
            const label = { assignment: 'Assignment', unassignment: 'Unassignment', reassignment: 'Reassignment' }[action];
            throw new ServiceUnavailableException(`${label} is disabled pending transaction verification.`);
        }
    }
};
ProductionDispatchPermission = __decorate([
    Injectable()
], ProductionDispatchPermission);
export { ProductionDispatchPermission };
//# sourceMappingURL=dispatch-permission.js.map