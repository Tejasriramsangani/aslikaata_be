var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { DispatchPermission, ProductionDispatchPermission } from '../../common/security/dispatch-permission.js';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Pickup, PickupSchema } from './schemas/pickup.schema.js';
import { PickupEvent, PickupEventSchema } from './schemas/pickup-event.schema.js';
import { PickupQrToken, PickupQrTokenSchema } from './schemas/pickup-qr-token.schema.js';
import { Address, AddressSchema } from '../customers/schemas/address.schema.js';
import { TimeSlot, TimeSlotSchema } from '../catalog/schemas/time-slot.schema.js';
import { WeightRange, WeightRangeSchema } from '../catalog/schemas/weight-range.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { EmployeeDocument, EmployeeDocumentSchema } from '../employees/schemas/employee-document.schema.js';
import { CustomerProfile, CustomerProfileSchema } from '../customers/schemas/customer-profile.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { Vehicle, VehicleSchema } from '../routing/schemas/vehicle.schema.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { RoutingModule } from '../routing/routing.module.js';
import { forwardRef } from '@nestjs/common';
import { PickupStateMachineService } from './pickup-state-machine.service.js';
import { PickupsService } from './pickups.service.js';
import { PickupsController } from './pickups.controller.js';
import { AdminPickupActivityController } from './admin-pickup-activity.controller.js';
import { AdminPickupManagementController } from './admin-pickup-management.controller.js';
import { Settlement, SettlementSchema } from '../settlements/schemas/settlement.schema.js';
let PickupsModule = class PickupsModule {
};
PickupsModule = __decorate([
    Module({
        imports: [
            CatalogModule,
            OutboxModule,
            AnalyticsModule,
            forwardRef(() => RoutingModule),
            MongooseModule.forFeature([
                { name: Pickup.name, schema: PickupSchema },
                { name: PickupEvent.name, schema: PickupEventSchema },
                { name: Settlement.name, schema: SettlementSchema },
                { name: PickupQrToken.name, schema: PickupQrTokenSchema },
                { name: Address.name, schema: AddressSchema },
                { name: TimeSlot.name, schema: TimeSlotSchema },
                { name: WeightRange.name, schema: WeightRangeSchema },
                { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
                { name: EmployeeDocument.name, schema: EmployeeDocumentSchema },
                { name: CustomerProfile.name, schema: CustomerProfileSchema },
                { name: User.name, schema: UserSchema },
                { name: Vehicle.name, schema: VehicleSchema },
            ]),
        ],
        controllers: [PickupsController, AdminPickupActivityController, AdminPickupManagementController],
        providers: [PickupStateMachineService, PickupsService, { provide: DispatchPermission, useClass: ProductionDispatchPermission }],
        exports: [PickupsService, PickupStateMachineService, MongooseModule],
    })
], PickupsModule);
export { PickupsModule };
//# sourceMappingURL=pickups.module.js.map