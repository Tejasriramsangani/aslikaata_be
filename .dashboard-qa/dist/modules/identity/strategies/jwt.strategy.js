var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { AdminCredential } from '../schemas/admin-credential.schema.js';
import { isStaffRole } from '../../../common/decorators/staff-access.decorator.js';
import { UserRole } from '../../../common/decorators/roles.decorator.js';
import { User, UserStatus } from '../schemas/user.schema.js';
import { Session } from '../schemas/session.schema.js';
let JwtStrategy = class JwtStrategy extends PassportStrategy(Strategy) {
    adminModel;
    userModel;
    sessionModel;
    constructor(configService, adminModel, userModel, sessionModel) {
        super({
            jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false,
            secretOrKey: configService.getOrThrow('JWT_ACCESS_SECRET'),
        });
        this.adminModel = adminModel;
        this.userModel = userModel;
        this.sessionModel = sessionModel;
    }
    async validate(payload) {
        if (!isValidObjectId(payload.sub) || !payload.sessionId || !isValidObjectId(payload.sessionId) || !Array.isArray(payload.roles)) {
            throw new UnauthorizedException('Invalid token payload');
        }
        const [user, session] = await Promise.all([
            this.userModel.findById(payload.sub).select('roles status').lean(),
            this.sessionModel.findOne({ _id: payload.sessionId, userId: payload.sub, revokedAt: null, expiresAt: { $gt: new Date() } }).select('_id').lean(),
        ]);
        if (!user || user.status !== UserStatus.ACTIVE || !session || !Array.isArray(user.roles)) {
            throw new UnauthorizedException('Session is no longer active');
        }
        const roles = user.roles.filter((role) => payload.roles.includes(role));
        if (!roles.length)
            throw new UnauthorizedException('Session is no longer active');
        let staffRole;
        if (roles.includes(UserRole.ADMIN)) {
            const cred = await this.adminModel.findOne({ userId: payload.sub }).select('role').lean();
            if (cred && isStaffRole(cred.role))
                staffRole = cred.role;
        }
        return {
            userId: payload.sub,
            mobile: payload.mobile,
            email: payload.email,
            roles,
            sessionId: payload.sessionId,
            staffRole,
        };
    }
};
JwtStrategy = __decorate([
    Injectable(),
    __param(1, InjectModel(AdminCredential.name)),
    __param(2, InjectModel(User.name)),
    __param(3, InjectModel(Session.name)),
    __metadata("design:paramtypes", [ConfigService,
        Model,
        Model,
        Model])
], JwtStrategy);
export { JwtStrategy };
//# sourceMappingURL=jwt.strategy.js.map