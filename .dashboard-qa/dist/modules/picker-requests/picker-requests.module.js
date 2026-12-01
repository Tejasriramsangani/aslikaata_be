var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PickerRequest, PickerRequestSchema } from './schemas/picker-request.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { AuditLog, AuditLogSchema } from '../../common/audit/audit-log.schema.js';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PickerRequestsService } from './picker-requests.service.js';
import { PickerRequestsAdminController, PickerRequestsPublicController, } from './picker-requests.controller.js';
let PickerRequestsModule = class PickerRequestsModule {
};
PickerRequestsModule = __decorate([
    Module({
        imports: [
            IdentityModule,
            NotificationsModule,
            MongooseModule.forFeature([
                { name: PickerRequest.name, schema: PickerRequestSchema },
                { name: User.name, schema: UserSchema },
                { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
                { name: AuditLog.name, schema: AuditLogSchema },
            ]),
        ],
        controllers: [PickerRequestsPublicController, PickerRequestsAdminController],
        providers: [PickerRequestsService],
        exports: [PickerRequestsService],
    })
], PickerRequestsModule);
export { PickerRequestsModule };
//# sourceMappingURL=picker-requests.module.js.map