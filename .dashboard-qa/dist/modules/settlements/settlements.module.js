var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Settlement, SettlementSchema } from './schemas/settlement.schema.js';
import { DonationRecipient, DonationRecipientSchema } from './schemas/donation-recipient.schema.js';
import { Invoice, InvoiceSchema } from '../invoices/schemas/invoice.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { OtpChallenge, OtpChallengeSchema } from '../identity/schemas/otp-challenge.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { CustomerProfile, CustomerProfileSchema } from '../customers/schemas/customer-profile.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { SettlementsService } from './settlements.service.js';
import { SettlementsController } from './settlements.controller.js';
import { PickupsModule } from '../pickups/pickups.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
let SettlementsModule = class SettlementsModule {
};
SettlementsModule = __decorate([
    Module({
        imports: [
            PickupsModule,
            IdentityModule,
            OutboxModule,
            AnalyticsModule,
            MongooseModule.forFeature([
                { name: Settlement.name, schema: SettlementSchema },
                { name: DonationRecipient.name, schema: DonationRecipientSchema },
                { name: Invoice.name, schema: InvoiceSchema },
                { name: Pickup.name, schema: PickupSchema },
                { name: OtpChallenge.name, schema: OtpChallengeSchema },
                { name: User.name, schema: UserSchema },
                { name: CustomerProfile.name, schema: CustomerProfileSchema },
                { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
            ]),
        ],
        controllers: [SettlementsController],
        providers: [SettlementsService],
        exports: [SettlementsService, MongooseModule],
    })
], SettlementsModule);
export { SettlementsModule };
//# sourceMappingURL=settlements.module.js.map