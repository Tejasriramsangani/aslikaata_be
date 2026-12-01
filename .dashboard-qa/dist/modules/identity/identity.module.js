var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { User, UserSchema } from './schemas/user.schema.js';
import { Session, SessionSchema } from './schemas/session.schema.js';
import { OtpChallenge, OtpChallengeSchema } from './schemas/otp-challenge.schema.js';
import { AdminCredential, AdminCredentialSchema } from './schemas/admin-credential.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { IdentityService } from './identity.service.js';
import { IdentityController } from './identity.controller.js';
import { AdminUsersController } from './admin-users.controller.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { ConfigService } from '@nestjs/config';
import { Fast2SmsService } from './sms/fast2sms.service.js';
import { Fast2SmsWhatsappService } from './sms/fast2sms-whatsapp.service.js';
import { SMS_SERVICE } from './sms/sms.interface.js';
import { MockSmsService } from './sms/mock-sms.service.js';
let IdentityModule = class IdentityModule {
};
IdentityModule = __decorate([
    Module({
        imports: [
            MongooseModule.forFeature([
                { name: User.name, schema: UserSchema },
                { name: Session.name, schema: SessionSchema },
                { name: OtpChallenge.name, schema: OtpChallengeSchema },
                { name: AdminCredential.name, schema: AdminCredentialSchema },
                { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
            ]),
            PassportModule.register({ defaultStrategy: 'jwt' }),
            JwtModule.register({}),
        ],
        controllers: [IdentityController, AdminUsersController],
        providers: [
            IdentityService,
            JwtStrategy,
            {
                provide: SMS_SERVICE,
                useFactory: (configService) => {
                    const provider = configService.get('SMS_PROVIDER', 'mock');
                    if (provider === 'fast2sms') {
                        const sms = new Fast2SmsService(configService);
                        if (configService.get('FAST2SMS_CHANNEL', 'sms').toLowerCase() === 'whatsapp') {
                            const fallback = configService.get('FAST2SMS_WA_FALLBACK_TO_SMS', 'false') === 'true';
                            return new Fast2SmsWhatsappService(configService, fallback ? sms : undefined);
                        }
                        return sms;
                    }
                    return new MockSmsService();
                },
                inject: [ConfigService],
            },
        ],
        exports: [IdentityService, JwtStrategy, PassportModule, JwtModule, MongooseModule, SMS_SERVICE],
    })
], IdentityModule);
export { IdentityModule };
//# sourceMappingURL=identity.module.js.map