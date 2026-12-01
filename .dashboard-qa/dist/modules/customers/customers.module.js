var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { AdminCustomerEditController, CustomerAdminEvent, CustomerAdminEventSchema } from './admin-customer-edit.controller.js';
import { CustomerReportingService } from './customer-reporting.service.js';
import { CustomerReportingController } from './customer-reporting.controller.js';
import { PickupEvent, PickupEventSchema } from '../pickups/schemas/pickup-event.schema.js';
import { MongooseModule } from '@nestjs/mongoose';
import { CustomerProfile, CustomerProfileSchema } from './schemas/customer-profile.schema.js';
import { Address, AddressSchema } from './schemas/address.schema.js';
import { CustomersService } from './customers.service.js';
import { CustomersController } from './customers.controller.js';
import { AdminCustomersController } from './admin-customers.controller.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { SupportTicket, SupportTicketSchema, SupportTicketEvent, SupportTicketEventSchema } from './schemas/support-ticket.schema.js';
let CustomersModule = class CustomersModule {
};
CustomersModule = __decorate([
    Module({
        imports: [
            MongooseModule.forFeature([
                { name: CustomerAdminEvent.name, schema: CustomerAdminEventSchema },
                { name: PickupEvent.name, schema: PickupEventSchema },
                { name: CustomerProfile.name, schema: CustomerProfileSchema },
                { name: Address.name, schema: AddressSchema },
                { name: User.name, schema: UserSchema },
                { name: Pickup.name, schema: PickupSchema },
                { name: SupportTicket.name, schema: SupportTicketSchema },
                { name: SupportTicketEvent.name, schema: SupportTicketEventSchema },
            ]),
        ],
        controllers: [CustomersController, AdminCustomersController, CustomerReportingController, AdminCustomerEditController],
        providers: [CustomersService, CustomerReportingService],
        exports: [CustomersService, MongooseModule],
    })
], CustomersModule);
export { CustomersModule };
//# sourceMappingURL=customers.module.js.map