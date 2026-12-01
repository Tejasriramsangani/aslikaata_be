import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { EmployeeProfile, EmployeeProfileSchema } from './schemas/employee-profile.schema.js';
import { EmployeeDocument, EmployeeDocumentSchema } from './schemas/employee-document.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { Session, SessionSchema } from '../identity/schemas/session.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { PickupEvent, PickupEventSchema } from '../pickups/schemas/pickup-event.schema.js';
import { AuditLog, AuditLogSchema } from '../../common/audit/audit-log.schema.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { EmployeesService } from './employees.service.js';
import { EmployeesController } from './employees.controller.js';
import { EmployeeLocationController } from './employee-location.controller.js';
import { OperationsModule } from '../operations/operations.module.js';

@Module({
  imports: [
    OutboxModule,
    OperationsModule,
    MongooseModule.forFeature([
      { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
      { name: EmployeeDocument.name, schema: EmployeeDocumentSchema },
      { name: User.name, schema: UserSchema },
      { name: Session.name, schema: SessionSchema },
      { name: Pickup.name, schema: PickupSchema },
      { name: PickupEvent.name, schema: PickupEventSchema },
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: Division.name, schema: DivisionSchema },
    ]),
  ],
  controllers: [EmployeesController, EmployeeLocationController],
  providers: [EmployeesService],
  exports: [EmployeesService, MongooseModule],
})
export class EmployeesModule {}
