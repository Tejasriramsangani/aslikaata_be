import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../common/database/database.module.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { FundPolicy, FundPolicySchema, FundReservation, FundReservationSchema, FundApproval, FundApprovalSchema, FundEvent, FundEventSchema } from './schemas/fund-authorization.schema.js';
import { FundAuthorizationService } from './fund-authorization.service.js';
import { AdminFundAuthorizationController, EmployeeFundAuthorizationController } from './fund-authorization.controller.js';

@Module({
  imports: [DatabaseModule, MongooseModule.forFeature([
    { name: FundPolicy.name, schema: FundPolicySchema },
    { name: FundReservation.name, schema: FundReservationSchema },
    { name: FundApproval.name, schema: FundApprovalSchema },
    { name: FundEvent.name, schema: FundEventSchema },
    { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
    { name: User.name, schema: UserSchema },
    { name: AdminCredential.name, schema: AdminCredentialSchema },
    { name: Division.name, schema: DivisionSchema },
    { name: Pickup.name, schema: PickupSchema },
  ])],
  controllers: [AdminFundAuthorizationController, EmployeeFundAuthorizationController],
  providers: [FundAuthorizationService],
  exports: [FundAuthorizationService],
})
export class FundAuthorizationModule {}
