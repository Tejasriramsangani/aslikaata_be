import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Settlement, SettlementSchema } from './schemas/settlement.schema.js';
import { DonationRecipient, DonationRecipientSchema } from './schemas/donation-recipient.schema.js';
import { Invoice, InvoiceSchema } from '../invoices/schemas/invoice.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { PickupEvent, PickupEventSchema } from '../pickups/schemas/pickup-event.schema.js';
import { OtpChallenge, OtpChallengeSchema } from '../identity/schemas/otp-challenge.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { CustomerProfile, CustomerProfileSchema } from '../customers/schemas/customer-profile.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { PickupInventoryReceipt, PickupInventoryReceiptSchema } from './schemas/pickup-inventory-receipt.schema.js';

import { SettlementsService } from './settlements.service.js';
import { SettlementsController } from './settlements.controller.js';
import { PickupsModule } from '../pickups/pickups.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { FinancialLedgerModule } from '../finance/financial-ledger.module.js';
import { FundAuthorizationModule } from '../fund-authorization/fund-authorization.module.js';
import { PaymentAuthorizationModule } from '../payment-authorization/payment-authorization.module.js';
import { OperationsModule } from '../operations/operations.module.js';

@Module({
  imports: [
    PickupsModule,
    IdentityModule,
    OutboxModule,
    NotificationsModule,
    AnalyticsModule,
    FinancialLedgerModule,
    FundAuthorizationModule,
    PaymentAuthorizationModule,
    OperationsModule,
    MongooseModule.forFeature([
      { name: Settlement.name, schema: SettlementSchema },
      { name: DonationRecipient.name, schema: DonationRecipientSchema },
      { name: Invoice.name, schema: InvoiceSchema },
      { name: Pickup.name, schema: PickupSchema },
      { name: PickupEvent.name, schema: PickupEventSchema },
      { name: OtpChallenge.name, schema: OtpChallengeSchema },
      { name: User.name, schema: UserSchema },
      { name: CustomerProfile.name, schema: CustomerProfileSchema },
      { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
      { name: PickupInventoryReceipt.name, schema: PickupInventoryReceiptSchema },
    ]),
  ],
  controllers: [SettlementsController],
  providers: [SettlementsService],
  exports: [SettlementsService, MongooseModule],
})
export class SettlementsModule {}
