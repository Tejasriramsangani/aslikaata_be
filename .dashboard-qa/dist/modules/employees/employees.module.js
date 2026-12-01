var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EmployeeProfile, EmployeeProfileSchema } from './schemas/employee-profile.schema.js';
import { EmployeeDocument, EmployeeDocumentSchema } from './schemas/employee-document.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { Session, SessionSchema } from '../identity/schemas/session.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { PickupEvent, PickupEventSchema } from '../pickups/schemas/pickup-event.schema.js';
import { AuditLog, AuditLogSchema } from '../../common/audit/audit-log.schema.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { EmployeesService } from './employees.service.js';
import { EmployeesController } from './employees.controller.js';
import { EmployeeLocationController } from './employee-location.controller.js';
let EmployeesModule = class EmployeesModule {
};
EmployeesModule = __decorate([
    Module({
        imports: [
            OutboxModule,
            MongooseModule.forFeature([
                { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
                { name: EmployeeDocument.name, schema: EmployeeDocumentSchema },
                { name: User.name, schema: UserSchema },
                { name: Session.name, schema: SessionSchema },
                { name: Pickup.name, schema: PickupSchema },
                { name: PickupEvent.name, schema: PickupEventSchema },
                { name: AuditLog.name, schema: AuditLogSchema },
            ]),
        ],
        controllers: [EmployeesController, EmployeeLocationController],
        providers: [EmployeesService],
        exports: [EmployeesService, MongooseModule],
    })
], EmployeesModule);
export { EmployeesModule };
//# sourceMappingURL=employees.module.js.map