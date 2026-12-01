import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../common/database/database.module.js';
import { PaymentAuthorizationModule } from '../payment-authorization/payment-authorization.module.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { CustomerProfile, CustomerProfileSchema } from '../customers/schemas/customer-profile.schema.js';
import { Beneficiary, BeneficiarySchema, BeneficiaryEvent, BeneficiaryEventSchema, PickupBeneficiarySelection, PickupBeneficiarySelectionSchema } from './beneficiary.schema.js';
import { BeneficiaryService } from './beneficiary.service.js';
import { CustomerBeneficiaryController, CustomerPickupBeneficiaryController, EmployeePickupBeneficiaryController, AdminBeneficiaryController } from './beneficiary.controller.js';

@Module({ imports: [DatabaseModule, PaymentAuthorizationModule, MongooseModule.forFeature([
  { name: Beneficiary.name, schema: BeneficiarySchema }, { name: PickupBeneficiarySelection.name, schema: PickupBeneficiarySelectionSchema },
  { name: BeneficiaryEvent.name, schema: BeneficiaryEventSchema }, { name: Pickup.name, schema: PickupSchema },
  { name: User.name, schema: UserSchema }, { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
  { name: AdminCredential.name, schema: AdminCredentialSchema }, { name: Division.name, schema: DivisionSchema },
  { name: CustomerProfile.name, schema: CustomerProfileSchema },
])], controllers: [CustomerBeneficiaryController, CustomerPickupBeneficiaryController, EmployeePickupBeneficiaryController, AdminBeneficiaryController], providers: [BeneficiaryService], exports: [BeneficiaryService] })
export class BeneficiaryModule {}
