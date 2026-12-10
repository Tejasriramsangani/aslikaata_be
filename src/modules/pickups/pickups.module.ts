import { DispatchPermission, ProductionDispatchPermission } from '../../common/security/dispatch-permission.js';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Pickup, PickupSchema } from './schemas/pickup.schema.js';
import { ScrapPhotoEvidence, ScrapPhotoEvidenceSchema } from './schemas/scrap-photo-evidence.schema.js';
import { CustomerPickupPhoto, CustomerPickupPhotoSchema } from './schemas/customer-pickup-photo.schema.js';
import { PickupEvidenceReview, PickupEvidenceReviewSchema } from './schemas/pickup-evidence-review.schema.js';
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
import { GeoModule } from '../geo/geo.module.js';
import { forwardRef } from '@nestjs/common';

import { PickupStateMachineService } from './pickup-state-machine.service.js';
import { PickupsService } from './pickups.service.js';
import { PickupsController } from './pickups.controller.js';
import { AdminPickupActivityController } from './admin-pickup-activity.controller.js';
import { AdminPickupManagementController } from './admin-pickup-management.controller.js';
import { AdminPickupEvidenceController } from './admin-pickup-evidence.controller.js';
import { Settlement, SettlementSchema } from '../settlements/schemas/settlement.schema.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { FinancialLedgerModule } from '../finance/financial-ledger.module.js';
import { FundAuthorizationModule } from '../fund-authorization/fund-authorization.module.js';
import { PaymentInstruction, PaymentInstructionSchema } from '../payment-authorization/payment-authorization.schema.js';
import { OtpChallenge, OtpChallengeSchema } from '../identity/schemas/otp-challenge.schema.js';
import { DonationRecipient, DonationRecipientSchema } from '../settlements/schemas/donation-recipient.schema.js';
import { OperationsModule } from '../operations/operations.module.js';
import { ScrapPhotoEvidenceService } from './scrap-photo-evidence.service.js';
import { CustomerPickupPhotoService } from './customer-pickup-photo.service.js';
import { AdminPickupEvidenceService } from './admin-pickup-evidence.service.js';

@Module({
  imports: [
    CatalogModule,
    OutboxModule,
    AnalyticsModule,
    forwardRef(() => RoutingModule),
    GeoModule,
    FinancialLedgerModule,
    FundAuthorizationModule,
    OperationsModule,
    MongooseModule.forFeature([
      { name: Pickup.name, schema: PickupSchema },
      { name: ScrapPhotoEvidence.name, schema: ScrapPhotoEvidenceSchema },
      { name: CustomerPickupPhoto.name, schema: CustomerPickupPhotoSchema },
      { name: PickupEvidenceReview.name, schema: PickupEvidenceReviewSchema },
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
      { name: AdminCredential.name, schema: AdminCredentialSchema },
      { name: PaymentInstruction.name, schema: PaymentInstructionSchema },
      { name: OtpChallenge.name, schema: OtpChallengeSchema },
      { name: DonationRecipient.name, schema: DonationRecipientSchema },
    ]),
  ],
  controllers: [PickupsController, AdminPickupActivityController, AdminPickupManagementController, AdminPickupEvidenceController],
  providers: [PickupStateMachineService, PickupsService, ScrapPhotoEvidenceService, CustomerPickupPhotoService, AdminPickupEvidenceService, { provide: DispatchPermission, useClass: ProductionDispatchPermission }],
  exports: [PickupsService, PickupStateMachineService, ScrapPhotoEvidenceService, CustomerPickupPhotoService, AdminPickupEvidenceService, MongooseModule],
})
export class PickupsModule {}
