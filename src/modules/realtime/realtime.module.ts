import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { RealtimeGateway } from './realtime.gateway.js';
import { MongooseModule } from '@nestjs/mongoose';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { Session, SessionSchema } from '../identity/schemas/session.schema.js';

@Global()
@Module({
  imports: [JwtModule.register({}), MongooseModule.forFeature([
    { name: Pickup.name, schema: PickupSchema },
    { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
    { name: User.name, schema: UserSchema },
    { name: AdminCredential.name, schema: AdminCredentialSchema },
    { name: Session.name, schema: SessionSchema },
  ])],
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
