var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { RealtimeGateway } from './realtime.gateway.js';
import { MongooseModule } from '@nestjs/mongoose';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { Session, SessionSchema } from '../identity/schemas/session.schema.js';
let RealtimeModule = class RealtimeModule {
};
RealtimeModule = __decorate([
    Global(),
    Module({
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
], RealtimeModule);
export { RealtimeModule };
//# sourceMappingURL=realtime.module.js.map