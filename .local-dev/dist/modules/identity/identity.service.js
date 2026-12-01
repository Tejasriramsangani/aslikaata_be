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
var IdentityService_1;
import { Injectable, BadRequestException, NotFoundException, UnauthorizedException, ForbiddenException, Inject, Logger, ServiceUnavailableException, } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { User, UserStatus } from './schemas/user.schema.js';
import { Session } from './schemas/session.schema.js';
import { OtpChallenge, OtpPurpose } from './schemas/otp-challenge.schema.js';
import { AdminCredential } from './schemas/admin-credential.schema.js';
import { EmployeeProfile, EmployeeStatus, } from '../employees/schemas/employee-profile.schema.js';
import { SMS_SERVICE } from './sms/sms.interface.js';
import { CryptoUtil } from '../../common/utils/crypto.util.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import { isStaffRole } from '../../common/decorators/staff-access.decorator.js';
let IdentityService = IdentityService_1 = class IdentityService {
    userModel;
    sessionModel;
    otpModel;
    adminModel;
    smsService;
    jwtService;
    configService;
    employeeProfileModel;
    logger = new Logger(IdentityService_1.name);
    constructor(userModel, sessionModel, otpModel, adminModel, smsService, jwtService, configService, employeeProfileModel) {
        this.userModel = userModel;
        this.sessionModel = sessionModel;
        this.otpModel = otpModel;
        this.adminModel = adminModel;
        this.smsService = smsService;
        this.jwtService = jwtService;
        this.configService = configService;
        this.employeeProfileModel = employeeProfileModel;
    }
    async onModuleInit() {
        try {
            await this.bootstrapFirstAdminFromEnv();
            if (process.env.SEED_DEMO_DATA !== 'true')
                return;
            for (const testUser of [
                { mobile: '9999999999', roles: [UserRole.ADMIN, UserRole.CUSTOMER, UserRole.EMPLOYEE] },
                { mobile: '9848011111', roles: [UserRole.EMPLOYEE] },
                { mobile: '9848022222', roles: [UserRole.EMPLOYEE] },
            ]) {
                let u = await this.userModel.findOne({
                    mobile: { $in: [testUser.mobile, `+91${testUser.mobile}`] },
                });
                if (!u) {
                    await this.userModel.create({
                        mobile: testUser.mobile,
                        roles: testUser.roles,
                        status: UserStatus.ACTIVE,
                        lastLoginAt: new Date(),
                    });
                    this.logger.log(`Test account auto-provisioned: ${testUser.mobile}`);
                }
                else {
                    let updated = false;
                    for (const r of testUser.roles) {
                        if (!u.roles.includes(r)) {
                            u.roles.push(r);
                            updated = true;
                        }
                    }
                    if (updated)
                        await u.save();
                }
            }
        }
        catch (err) {
            this.logger.warn(`Default seeding skipped or error: ${err.message}`);
        }
    }
    async bootstrapFirstAdminFromEnv() {
        const email = this.configService.get('ADMIN_BOOTSTRAP_EMAIL')?.trim();
        const password = this.configService.get('ADMIN_BOOTSTRAP_PASSWORD');
        if (!email || !password)
            return;
        if ((await this.adminModel.estimatedDocumentCount()) > 0)
            return;
        if (password.length < 8) {
            this.logger.warn('ADMIN_BOOTSTRAP_PASSWORD must be at least 8 characters; skipped.');
            return;
        }
        await this.createAdminUser({
            name: this.configService.get('ADMIN_BOOTSTRAP_NAME') || 'Super Admin',
            email,
            mobile: this.configService.get('ADMIN_BOOTSTRAP_MOBILE') || '9000000000',
            role: 'SUPER_ADMIN',
            password,
        });
        this.logger.log(`Bootstrapped first Super Admin: ${email.toLowerCase()}`);
    }
    isMockOtpMode() {
        return (this.configService.get('SMS_PROVIDER', 'mock') === 'mock' &&
            process.env.NODE_ENV !== 'production');
    }
    async assertEmployeeAccount(mobile) {
        const users = await this.userModel.find({ mobile: { $in: [mobile, `+91${mobile}`] } });
        const withRole = users.filter((u) => u.roles.includes(UserRole.EMPLOYEE));
        const profiles = withRole.length
            ? await this.employeeProfileModel
                .find({ userId: { $in: withRole.map((u) => String(u._id)) } })
                .select('userId status')
                .lean()
            : [];
        const profileOf = (u) => profiles.find((p) => String(p.userId) === String(u._id));
        const employee = withRole.find((u) => profileOf(u));
        const profile = employee ? profileOf(employee) : undefined;
        if (!employee || !profile || profile.status === EmployeeStatus.REJECTED) {
            throw new NotFoundException({
                message: "You don't have an account on this app yet. Raise a request to become a freelance picker.",
                details: { code: 'EMPLOYEE_ACCOUNT_NOT_FOUND' },
            });
        }
        if (employee.status !== UserStatus.ACTIVE || profile.status === EmployeeStatus.SUSPENDED) {
            throw new ForbiddenException({
                message: 'Your account has been suspended. Please contact support.',
                details: { code: 'ACCOUNT_SUSPENDED' },
            });
        }
        return employee;
    }
    async sendOtp(dto) {
        const now = new Date();
        if (dto.loginRole === UserRole.EMPLOYEE) {
            await this.assertEmployeeAccount(dto.mobile);
        }
        const existing = await this.otpModel
            .findOne({
            mobile: dto.mobile,
            purpose: dto.purpose,
            consumedAt: null,
            expiresAt: { $gt: now },
        })
            .sort({ createdAt: -1 });
        if (existing && existing.resendCooldownUntil > now) {
            const waitSec = Math.ceil((existing.resendCooldownUntil.getTime() - now.getTime()) / 1000);
            throw new BadRequestException(`Please wait ${waitSec} seconds before requesting a new OTP`);
        }
        const rawOtp = CryptoUtil.generateOtp(6);
        const codeHash = CryptoUtil.hashSha256(rawOtp, dto.mobile);
        const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
        const resendCooldownUntil = new Date(now.getTime() + 60 * 1000);
        const challenge = await this.otpModel.create({
            mobile: dto.mobile,
            purpose: dto.purpose,
            pickupId: dto.pickupId || null,
            codeHash,
            attempts: 0,
            maxAttempts: 3,
            expiresAt,
            resendCooldownUntil,
        });
        let deliveryPurpose = dto.purpose;
        if (dto.purpose === OtpPurpose.LOGIN && dto.loginRole !== UserRole.EMPLOYEE &&
            this.configService.get('FAST2SMS_WA_SIGNUP_OTP_ENABLED', 'false') === 'true' &&
            this.configService.get('SMS_PROVIDER') === 'fast2sms' &&
            this.configService.get('FAST2SMS_CHANNEL') === 'whatsapp') {
            const account = await this.userModel.findOne({ mobile: { $in: [dto.mobile, `+91${dto.mobile}`] } });
            if (!account)
                deliveryPurpose = 'SIGNUP';
        }
        const delivered = await this.smsService.sendOtp(dto.mobile, rawOtp, deliveryPurpose);
        if (!delivered && !this.isMockOtpMode()) {
            await this.otpModel.deleteOne({ _id: challenge._id });
            throw new ServiceUnavailableException({
                message: 'We could not send the OTP right now. Please try again in a moment.',
                details: { code: 'OTP_SMS_FAILED' },
            });
        }
        return {
            message: 'OTP sent successfully',
            cooldownSeconds: 60,
            ...(this.isMockOtpMode() ? { devOtp: rawOtp } : {}),
        };
    }
    async verifyOtp(dto) {
        const now = new Date();
        const isMasterTestOtp = dto.code === '123456' && this.isMockOtpMode();
        const challenge = await this.otpModel
            .findOne({
            mobile: dto.mobile,
            purpose: dto.purpose,
            consumedAt: null,
            expiresAt: { $gt: now },
        })
            .sort({ createdAt: -1 });
        if (!challenge && !isMasterTestOtp) {
            throw new BadRequestException('Invalid or expired OTP. Please request a new one.');
        }
        if (challenge && challenge.attempts >= challenge.maxAttempts && !isMasterTestOtp) {
            throw new BadRequestException('Maximum verification attempts exceeded. Please request a new OTP.');
        }
        const inputHash = CryptoUtil.hashSha256(dto.code, dto.mobile);
        if (challenge && challenge.codeHash !== inputHash && !isMasterTestOtp) {
            challenge.attempts += 1;
            await challenge.save();
            const remaining = challenge.maxAttempts - challenge.attempts;
            throw new BadRequestException(`Incorrect OTP. ${remaining} attempts remaining.`);
        }
        if (challenge) {
            challenge.consumedAt = now;
            await challenge.save();
        }
        if (dto.requestedRole === UserRole.ADMIN) {
            throw new ForbiddenException('The admin role cannot be requested through OTP sign-in');
        }
        const employeeUser = dto.requestedRole === UserRole.EMPLOYEE ? await this.assertEmployeeAccount(dto.mobile) : null;
        const roleToAssign = dto.requestedRole || UserRole.CUSTOMER;
        let user = employeeUser ??
            (await this.userModel.findOne({
                mobile: { $in: [dto.mobile, `+91${dto.mobile}`] },
            }));
        if (!user) {
            user = await this.userModel.create({
                mobile: dto.mobile,
                roles: [roleToAssign],
                status: UserStatus.ACTIVE,
                lastLoginAt: now,
            });
        }
        else {
            user.lastLoginAt = now;
            if (dto.requestedRole && !user.roles.includes(dto.requestedRole)) {
                user.roles.push(dto.requestedRole);
            }
            await user.save();
        }
        if (user.status !== UserStatus.ACTIVE) {
            throw new ForbiddenException('Your account has been suspended. Please contact support.');
        }
        const tokens = await this.createSession(user, dto.deviceInfo);
        return {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            user: {
                id: user._id.toString(),
                mobile: user.mobile,
                roles: user.roles,
                status: user.status,
            },
        };
    }
    async refreshSession(dto) {
        const refreshTokenHash = CryptoUtil.hashSha256(dto.refreshToken);
        const session = await this.sessionModel.findOne({ refreshTokenHash });
        if (!session) {
            throw new UnauthorizedException('Invalid refresh token');
        }
        if (session.revokedAt) {
            this.logger.warn(`Potential token reuse detected for session family ${session.familyId}! Revoking family.`);
            await this.sessionModel.updateMany({ familyId: session.familyId }, { revokedAt: new Date() });
            throw new UnauthorizedException('Security alert: Token reuse detected. Please log in again.');
        }
        if (session.expiresAt < new Date()) {
            throw new UnauthorizedException('Refresh token has expired. Please log in again.');
        }
        session.revokedAt = new Date();
        await session.save();
        const user = await this.userModel.findById(session.userId);
        if (!user || user.status !== UserStatus.ACTIVE) {
            throw new UnauthorizedException('User account no longer active');
        }
        return this.createSession(user, session.deviceInfo, session.familyId);
    }
    async adminLogin(dto) {
        const admin = await this.adminModel.findOne({ email: dto.email.toLowerCase() });
        if (!admin) {
            throw new UnauthorizedException('Invalid email or password');
        }
        if (admin.lockedUntil && admin.lockedUntil > new Date()) {
            throw new UnauthorizedException('Account temporarily locked. Please try again later.');
        }
        const isMatch = await bcrypt.compare(dto.password, admin.passwordHash);
        if (!isMatch) {
            admin.failedLoginAttempts += 1;
            if (admin.failedLoginAttempts >= 5) {
                admin.lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
            }
            await admin.save();
            throw new UnauthorizedException('Invalid email or password');
        }
        admin.failedLoginAttempts = 0;
        await admin.save();
        const user = await this.userModel.findById(admin.userId);
        if (!user || !user.roles.includes(UserRole.ADMIN)) {
            throw new ForbiddenException('User is not authorized as an Admin');
        }
        const tokens = await this.createSession(user);
        return {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            admin: {
                id: user._id.toString(),
                name: admin.name || 'Admin User',
                email: admin.email,
                mobile: user.mobile,
                role: admin.role || 'SUPER_ADMIN',
                assignedDivision: admin.assignedDivision || 'All Andhra Divisions',
                roles: user.roles,
            },
        };
    }
    async getAdminUsers() {
        const creds = await this.adminModel.find().lean();
        const results = [];
        for (const cred of creds) {
            const u = await this.userModel.findById(cred.userId).lean();
            results.push({
                id: cred._id.toString(),
                userId: cred.userId ? cred.userId.toString() : '',
                name: cred.name || 'Admin User',
                email: cred.email,
                mobile: u ? u.mobile : '',
                role: cred.role || 'SUPER_ADMIN',
                assignedDivision: cred.assignedDivision || 'All Andhra Divisions',
                status: u ? u.status : 'ACTIVE',
                lastLoginAt: u ? u.lastLoginAt : null,
                createdAt: cred.createdAt,
            });
        }
        return results;
    }
    async createAdminUser(dto) {
        const email = dto.email.toLowerCase().trim();
        if (!dto.password || dto.password.length < 8) {
            throw new BadRequestException('Password is required and must be at least 8 characters');
        }
        if (!isStaffRole(dto.role)) {
            throw new BadRequestException('Role must be one of SUPER_ADMIN, YARD_MANAGER, DISPATCHER or ACCOUNTANT');
        }
        const existing = await this.adminModel.findOne({ email });
        if (existing) {
            throw new BadRequestException('A user with this email address already exists');
        }
        let user = await this.userModel.findOne({ mobile: dto.mobile.trim() });
        if (!user) {
            user = await this.userModel.create({
                mobile: dto.mobile.trim(),
                roles: [UserRole.ADMIN],
                status: UserStatus.ACTIVE,
            });
        }
        else if (!user.roles.includes(UserRole.ADMIN)) {
            user.roles.push(UserRole.ADMIN);
            await user.save();
        }
        const passwordHash = await bcrypt.hash(dto.password, 10);
        const cred = await this.adminModel.create({
            userId: user._id.toString(),
            email,
            passwordHash,
            name: dto.name.trim(),
            role: dto.role,
            assignedDivision: dto.assignedDivision || 'All Andhra Divisions',
        });
        return {
            id: cred._id.toString(),
            userId: user._id.toString(),
            name: cred.name,
            email: cred.email,
            mobile: user.mobile,
            role: cred.role,
            assignedDivision: cred.assignedDivision,
            status: user.status,
        };
    }
    async deleteAdminUser(id) {
        const cred = await this.adminModel.findById(id);
        if (!cred) {
            throw new BadRequestException('User not found');
        }
        if (cred.email === 'admin@aslikaata.com') {
            throw new BadRequestException('Root Super Admin account cannot be deleted');
        }
        await this.adminModel.deleteOne({ _id: id });
        return { success: true, message: 'User removed successfully' };
    }
    async logout(sessionId) {
        if (!sessionId || !isValidObjectId(sessionId))
            return { loggedOut: true };
        const session = await this.sessionModel.findById(sessionId);
        if (session) {
            await this.sessionModel.updateMany({ familyId: session.familyId, revokedAt: null }, { revokedAt: new Date() });
        }
        return { loggedOut: true };
    }
    async createSession(user, deviceInfo, existingFamilyId) {
        const familyId = existingFamilyId || uuidv4();
        const rawRefreshToken = `${uuidv4()}-${uuidv4()}`;
        const refreshTokenHash = CryptoUtil.hashSha256(rawRefreshToken);
        const refreshExpiresInDays = 30;
        const expiresAt = new Date(Date.now() + refreshExpiresInDays * 24 * 60 * 60 * 1000);
        const session = await this.sessionModel.create({
            userId: user._id.toString(),
            refreshTokenHash,
            familyId,
            deviceInfo: deviceInfo || {},
            expiresAt,
        });
        let staffRole;
        if (user.roles.includes(UserRole.ADMIN)) {
            const cred = await this.adminModel.findOne({ userId: user._id.toString() }).select('role').lean();
            if (cred && isStaffRole(cred.role))
                staffRole = cred.role;
        }
        const payload = {
            sub: user._id.toString(),
            mobile: user.mobile,
            roles: user.roles,
            sessionId: session._id.toString(),
            ...(staffRole ? { staffRole } : {}),
        };
        const accessToken = this.jwtService.sign(payload, {
            secret: this.configService.get('JWT_ACCESS_SECRET'),
            expiresIn: (this.configService.get('JWT_ACCESS_EXPIRES_IN', '15m')),
        });
        return { accessToken, refreshToken: rawRefreshToken };
    }
};
IdentityService = IdentityService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(User.name)),
    __param(1, InjectModel(Session.name)),
    __param(2, InjectModel(OtpChallenge.name)),
    __param(3, InjectModel(AdminCredential.name)),
    __param(4, Inject(SMS_SERVICE)),
    __param(7, InjectModel(EmployeeProfile.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model, Object, JwtService,
        ConfigService,
        Model])
], IdentityService);
export { IdentityService };
//# sourceMappingURL=identity.service.js.map